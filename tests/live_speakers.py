"""Exercise the exact embedded agent stdin/stdout pipeline with local synthetic speech."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

ROOT = Path(__file__).resolve().parents[1]
voices = ['Tingting', 'Eddy (中文（中国大陆）)']
lines = ['今天我们给大家看一下这个礼盒里面的包装', '现在购买这款商品是什么时候可以发货呢',
         '发货的时间需要客服同事跟仓库进行核实', '那我们给大家看一下手提袋的具体数量',
         '这款礼盒是有两瓶的我们可以打开看一下', '好的我们先来核对一下今天的活动']
raw = bytearray()
with tempfile.TemporaryDirectory() as d:
    for i, phrase in enumerate(lines):
        name = Path(d) / f'voice-{i}.wav'
        subprocess.run(['say', '-v', voices[i % 2], '-o', str(name),
                        '--file-format=WAVE', '--data-format=LEI16@16000', phrase], check=True)
        with wave.open(str(name)) as w:
            raw.extend(w.readframes(w.getnframes()))
        raw.extend(bytes(30400))
output = subprocess.run([sys.executable, '-B', str(ROOT / 'live/asr_stdio.py')],
                        input=raw, capture_output=True, check=True)
labels = []
for line in output.stdout.splitlines():
    r = json.loads(line)
    if r.get('final') and r['text']:
        if not labels or labels[-1] != r['speaker']:
            labels.append(r['speaker'])
print('Speaker turns:', labels)
assert labels == [1, 2, 1, 2, 1, 2]
