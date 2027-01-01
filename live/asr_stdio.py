"""Embedded agent's private PCM stream. End of file flushes the last sentence."""
import json
import sys

from server import Speech
from speakers import Speakers
speakers = Speakers()

asr = Speech()
refiner = None
if '--sensevoice' in sys.argv:
    try:
        from refine import Refiner
        refiner = Refiner()
    except (ImportError, RuntimeError, ValueError, OSError):
        pass
print(json.dumps({'ready': True, 'refiner': refiner is not None}), flush=True)
prev = ''
while True:
    block = sys.stdin.buffer.read(6400)
    result = asr.accept(block, not block)
    if refiner:
        try:
            refiner.push(block, result)
        except (RuntimeError, ValueError, OSError):
            refiner = None
            print(json.dumps({'ready': True, 'refiner': False}), flush=True)
    speakers.push(block, result)
    if result["final"] or result["text"] != prev:
        print(json.dumps(result, ensure_ascii=False), flush=True)
    prev = "" if result["final"] else result["text"]
    if not block:
        break
