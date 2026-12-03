"""half.py <in.onnx> <out.onnx>: the same model in half precision, what goes in and comes out unchanged.
Whole, BiRefNet needs more than a 6 GB card has; halved, it takes 5.2 GB (2026-12-03)."""
import sys

import onnx
from onnxruntime.transformers.float16 import convert_float_to_float16

model = convert_float_to_float16(onnx.load(sys.argv[1]), keep_io_types=True, op_block_list=["Resize", "GridSample"])
onnx.save(model, sys.argv[2])
