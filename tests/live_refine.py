"""Compare both embedded modes on the same Mac-generated sales phrases."""
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import wave

ROOT = Path(__file__).resolve().parents[1]
phrases = [
    '今天我们给大家看一下这个礼盒里面的包装',
    '现在购买这款商品是什么时候可以发货呢',
    '发货的时间需要客服同事跟仓库进行核实',
    '那我们给大家看一下手提袋的具体数量',
    '这款礼盒是有两瓶的我们可以打开看一下',
    '好的我们先来核对一下今天的活动',
    '今天直播间给大家介绍的是第八代五粮液',
    '这款浓香型白酒产自四川宜宾',
    '泸州老窖和剑南春这两款有什么区别',
    '请问这款酒是酱香型还是浓香型',
    '礼盒里面有手提袋吗可以开发票吗',
    '瓶口有漏酒的情况请先联系售后',
]


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a):
        nxt = [i + 1]
        for j, y in enumerate(b):
            nxt.append(min(row[j + 1] + 1, nxt[-1] + 1, row[j] + (x != y)))
        row = nxt
    return row[-1]


def run(pcm, *flags):
    output = subprocess.run([sys.executable, '-B', str(ROOT / 'live/asr_stdio.py'), *flags],
                            input=pcm, capture_output=True, check=True)
    events = [json.loads(line) for line in output.stdout.splitlines()]
    assert events[0]['refiner'] == bool(flags)
    assert any(not e.get('final') and e.get('text') for e in events)
    finals = [e for e in events if e.get('final') and e['text']]
    assert any(e.get('refined') for e in finals) == bool(flags)
    assert all('speaker' in e for e in finals)
    text = ''.join(e['text'] for e in finals)
    return distance(''.join(phrases), re.sub(r'[^一-鿿0-9a-zA-Z]', '', text))

def test_audio():
    with tempfile.TemporaryDirectory() as tmp:
        for i, phrase in enumerate(phrases):
            voice = ['Tingting', 'Eddy (中文（中国大陆）)'][i % 2]
            f = Path(tmp) / 'phrase.wav'
            subprocess.run(['say', '-v', voice, '-o', str(f), '--file-format=WAVE',
                            '--data-format=LEI16@16000', phrase], check=True)
            with wave.open(str(f)) as w:
                yield phrase, w.readframes(w.getnframes())


if __name__ == '__main__':
    pcm = b''.join(raw + bytes(32000) for _, raw in test_audio())
    base = run(pcm)
    refined = run(pcm, '--sensevoice')
    print('Reference characters:', len(''.join(phrases)), 'stream errors:', base,
          'two-pass errors:', refined)
    assert refined < base
