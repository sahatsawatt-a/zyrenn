# syntax=docker/dockerfile:1
# The cut-out model (server.py): BiRefNet general (MIT), run by ONNX Runtime
# from the file its authors publish, so none of their own code runs. The model
# is baked in, and it starts without reaching out. Built by docker/cutout/compose.yml.
FROM python:3.12-slim AS runtime
COPY requirements.txt /tmp/requirements.txt
# Ready-built packages only: nothing of theirs runs while they are installed
RUN pip install --no-cache-dir --no-deps --only-binary :all: -r /tmp/requirements.txt
# Asked for by name as it loads, though the model uses neither
RUN pip install --no-cache-dir --no-deps --only-binary :all: nvidia-curand-cu12==10.3.2.106 nvidia-cuda-nvrtc-cu12==12.1.105
ENV PYTHONUNBUFFERED=1
ENV NVIDIA_LIBS=/usr/local/lib/python3.12/site-packages/nvidia
ENV LD_LIBRARY_PATH=${NVIDIA_LIBS}/cublas/lib:${NVIDIA_LIBS}/cudnn/lib:${NVIDIA_LIBS}/cufft/lib:${NVIDIA_LIBS}/curand/lib:${NVIDIA_LIBS}/cuda_nvrtc/lib:${NVIDIA_LIBS}/cuda_runtime/lib:${NVIDIA_LIBS}/nvjitlink/lib

FROM runtime AS model
RUN pip install --no-cache-dir --no-deps --only-binary :all: onnx==1.17.0
ADD --checksum=sha256:58f621f00f5d756097615970a88a791584600dcf7c45b18a0a6267535a1ebd3c \
    https://github.com/ZhengPeng7/BiRefNet/releases/download/v1/BiRefNet-general-epoch_244.onnx /tmp/whole.onnx
COPY half.py /tmp/half.py
RUN python /tmp/half.py /tmp/whole.onnx /tmp/birefnet-general.onnx && chmod a+r /tmp/birefnet-general.onnx

FROM runtime
COPY --from=model /tmp/birefnet-general.onnx /opt/models/birefnet-general.onnx
COPY server.py /srv/server.py
USER nobody
WORKDIR /srv
EXPOSE 3000
CMD ["python", "/srv/server.py"]
