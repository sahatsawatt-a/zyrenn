"""Teaches F5-TTS Thai a voice from recordings of it (#87), a piece at a time: started by server.py in a process
of its own, it trains until a time it is given, saves where it got to, and the next time carries on from there.

    python train.py <voice dir> <stop at, unix seconds>

<voice dir>/takes.csv     audio_file|text, every kept recording (absolute paths, 24 kHz mono WAV)
<voice dir>/train/        F5's own files: the prepared data, model_last.pt (to carry on from), and
                          listen_<update>.pt -- the weights alone, in half precision, every SAVE_EVERY updates
<voice dir>/progress.json {state, update, loss, started, until, saved: [updates], error?}

What fits a 6 GB card (measured in #83's pilot: 4.1 GB): fp16, 8-bit AdamW, recomputed activations, the EMA copy
kept off the GPU, batches of 1,600 frames added up four times (68 s of speech an update).
"""
import json
import os
import shutil
import subprocess
import sys
import time

# Importing bitsandbytes starts torch's compile workers, one a processor (12 here, 3 GB between them); nothing
# here is compiled, and with them the container ran out of memory at a save and was killed halfway through it
os.environ.setdefault("TORCHINDUCTOR_COMPILE_THREADS", "1")

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # docker/, for runlog
from runlog import RunLog  # noqa: E402

voice_dir, until = sys.argv[1], float(sys.argv[2])
train_dir = os.path.join(voice_dir, "train")
progress_path = os.path.join(voice_dir, "progress.json")
BASE = os.environ.get("F5_THAI_CKPT", "/models/f5-thai/model_1000000.pt")
VOCAB = os.environ.get("F5_THAI_VOCAB", "/models/f5-thai/vocab.txt")
SAVE_EVERY = int(os.environ.get("TRAIN_SAVE_EVERY", "300"))
KEEP = int(os.environ.get("TRAIN_KEEP", "6"))


def say(**fields):
    now = json.load(open(progress_path)) if os.path.exists(progress_path) else {}
    now.update(fields, at=time.time())
    tmp = progress_path + ".part"
    json.dump(now, open(tmp, "w"))
    os.replace(tmp, progress_path)


def prepare():
    """The kept recordings as F5's dataset, again each time: recordings may have been added since."""
    data = os.path.join(train_dir, "data")
    shutil.rmtree(data, ignore_errors=True)
    run = subprocess.run([sys.executable, "-m", "f5_tts.train.datasets.prepare_csv_wavs", os.path.join(voice_dir, "takes.csv"), data,
                          "--pretrain", "--workers", "2"], capture_output=True, text=True)
    if run.returncode != 0:
        raise RuntimeError("preparing the recordings: " + run.stderr[-400:])
    return data


log = RunLog("tts-train-" + os.path.basename(os.path.normpath(voice_dir)), until=until)


def main():
    os.makedirs(train_dir, exist_ok=True)
    say(state="preparing", until=until, error=None)
    data = prepare()

    import torch
    import f5_tts.model.trainer as T
    from f5_tts.model import CFM, DiT
    from f5_tts.model.dataset import load_dataset
    from f5_tts.model.utils import get_tokenizer

    if not any(f.startswith(("model_last", "pretrained_")) for f in os.listdir(train_dir)):
        os.symlink(BASE, os.path.join(train_dir, "pretrained_model_1000000.pt"))

    # Where the count of updates starts: F5 keeps its own in a local of its loop, so ours is the update the last
    # save got to (its model_last.pt says) plus each update since -- Keeper.update runs once an update
    last_ckpt = os.path.join(train_dir, "model_last.pt")
    start_update = 0
    if os.path.exists(last_ckpt):
        try:
            start_update = int(torch.load(last_ckpt, map_location="cpu", mmap=True, weights_only=False).get("update", 0))
        except Exception as e:  # cut short by a save that never finished (before saves were swapped in whole)
            print(f"model_last.pt cannot be read ({e}); set aside, learning from the base again", flush=True)
            os.replace(last_ckpt, last_ckpt + ".broken")
            if not any(f.startswith("pretrained_") for f in os.listdir(train_dir)):
                os.symlink(BASE, os.path.join(train_dir, "pretrained_model_1000000.pt"))

    def updates():
        return start_update + getattr(trainer_ref[0].ema_model, "ticks", 0)

    class Keeper(T.EMA):
        """No EMA on the GPU: the weights are copied over only when saved, and each save also leaves a
        listenable copy, half the size, of which the last KEEP are kept."""

        def to(self, *args, **kwargs):
            return super().to("cpu")

        def update(self):
            self.ticks = getattr(self, "ticks", 0) + 1
            if self.ticks % 20 == 0:
                say(state="training", update=updates())
                log.item(f"update {updates()}")
            if time.time() >= until or os.path.exists(os.path.join(voice_dir, "stop")):
                if os.path.exists(os.path.join(voice_dir, "stop")):
                    os.remove(os.path.join(voice_dir, "stop"))
                say(state="stopping", update=updates())
                trainer_ref[0].save_checkpoint(updates(), last=True)
                say(state="paused", update=updates())
                os._exit(0)

    T.EMA = Keeper

    # The data read in this process, not by workers: each worker was a fork of it, and a run carried on from a
    # save had two (F5 makes a second loader to skip the batches done), 1.1 GB between them -- the save then came
    # near the container's 6 GB. An update waits 3.5 s on the GPU; reading its clips here costs next to nothing
    real_loader = T.DataLoader

    def loader(*args, **kwargs):
        if kwargs.get("num_workers") == 0:
            kwargs["persistent_workers"] = False
        return real_loader(*args, **kwargs)

    T.DataLoader = loader
    mel = dict(n_fft=1024, hop_length=256, win_length=1024, n_mel_channels=100, target_sample_rate=24000, mel_spec_type="vocos")
    vocab_map, vocab_size = get_tokenizer(VOCAB, "custom")
    model = CFM(transformer=DiT(dim=1024, depth=22, heads=16, ff_mult=2, text_dim=512, conv_layers=4, text_mask_padding=False,
                                pe_attn_head=1, text_num_embeds=vocab_size, mel_dim=100, checkpoint_activations=True),
                mel_spec_kwargs=mel, vocab_char_map=vocab_map)
    trainer = T.Trainer(model, epochs=100000, learning_rate=1e-5, num_warmup_updates=200, save_per_updates=SAVE_EVERY,
                        last_per_updates=SAVE_EVERY, keep_last_n_checkpoints=1, checkpoint_path=train_dir,
                        batch_size_per_gpu=1600, batch_size_type="frame", max_samples=16, grad_accumulation_steps=4,
                        logger=None, bnb_optimizer=True, accelerate_kwargs=dict(mixed_precision="fp16"))
    trainer_ref = [trainer]

    save = trainer.save_checkpoint

    # Each save written beside the last and swapped in whole: killed halfway, the one before is still there
    accelerator_save = trainer.accelerator.save

    def save_whole(obj, path, *args, **kwargs):
        accelerator_save(obj, path + ".part", *args, **kwargs)
        os.replace(path + ".part", path)

    trainer.accelerator.save = save_whole

    def save_and_listen(update, last=False):
        # The EMA copy is the model as it is: what F5's own inference loads
        # weight by weight, into the copy's own tensors: no second whole copy of the model in RAM (that one, 1.35 GB,
        # had the service out-of-memory killed at its first save, #87)
        sd = trainer.accelerator.unwrap_model(trainer.model).state_dict()
        with torch.no_grad():
            for k, v in trainer.ema_model.ema_model.state_dict().items():
                if k in sd:
                    v.copy_(sd[k])
        del sd
        save(update, last)
        if not last:
            half = {"ema_model_state_dict": {k: (v.half() if v.is_floating_point() else v) for k, v in trainer.ema_model.state_dict().items()}}
            listen = os.path.join(train_dir, f"listen_{update}.pt")
            torch.save(half, listen + ".part")
            os.replace(listen + ".part", listen)
            del half
            import gc
            gc.collect()
            kept = sorted(int(f[7:-3]) for f in os.listdir(train_dir) if f.startswith("listen_") and f.endswith(".pt"))
            for old in kept[:-KEEP]:
                os.remove(os.path.join(train_dir, f"listen_{old}.pt"))
            say(saved=sorted(int(f[7:-3]) for f in os.listdir(train_dir) if f.startswith("listen_") and f.endswith(".pt")))

    trainer.save_checkpoint = save_and_listen
    # F5 reads a prepared set from its own data folder by name (its path form trips over a variable it never
    # sets, #86): point a name there
    from importlib.resources import files
    home = str(files("f5_tts").joinpath("../../data"))
    os.makedirs(home, exist_ok=True)
    name = "voice_" + os.path.basename(os.path.normpath(voice_dir))
    target = os.path.join(home, f"{name}_custom")
    if os.path.islink(target):
        os.remove(target)
    os.symlink(data, target)
    dataset = load_dataset(name, "custom", mel_spec_kwargs=mel)
    say(state="training", started=time.time())
    trainer.train(dataset, num_workers=0, resumable_with_seed=666)
    say(state="paused")


if __name__ == "__main__":
    try:
        main()
        log.end()
    except Exception as e:  # said where the app can read it
        say(state="failed", error=f"{type(e).__name__}: {e}"[-500:])
        log.end("failed", reason=f"{type(e).__name__}: {e}"[-300:])
        raise
