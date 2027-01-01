"""Compare local ASR on identical in-memory segments. Never save room audio."""
from pathlib import Path
import json
import os
import re
import sys
from time import perf_counter

import numpy as np
import sherpa_onnx as so

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'target/live'
RATE = 16000
sys.path.insert(0, str(ROOT / 'live'))
from refine import Refiner


def models():
    q = BASE / 'qwen3'
    return {
        'sv': Refiner().engine,
        'qw': so.OfflineRecognizer.from_qwen3_asr(
            conv_frontend=str(q / 'conv_frontend.onnx'),
            encoder=str(q / 'encoder.int8.onnx'), decoder=str(q / 'decoder.int8.onnx'),
            tokenizer=str(q / 'tokenizer'), num_threads=2, provider='cpu'),
    }


def decode(model, pcm):
    start = perf_counter()
    stream = model.create_stream()
    stream.accept_waveform(RATE, pcm)
    model.decode_stream(stream)
    text = stream.result.text.strip()
    return text, round(1000 * (perf_counter() - start), 1)


def normalize(text):
    return re.sub(r'[^一-鿿0-9a-z]', '', text.lower())


def compare(id, pcm):
    engines = models()
    for model in engines.values():
        decode(model, np.zeros(RATE, dtype=np.float32))
    length = 6 * RATE
    if len(pcm) < 2 * length:
        raise ValueError(f'Insufficient PCM: {len(pcm)/RATE:.2f}s')
    # Skip initial connection noise, and use two non-overlapping windows.
    for index, block in enumerate(np.split(pcm[-2*length:], 2)):
        result = dict(id=id, clip=index+1, seconds=len(block)/RATE,
                      rms=round(float(np.sqrt(np.mean(block**2))), 5))
        for key in (['sv','qw'] if index == 0 else ['qw','sv']):
            text, elapsed = decode(engines[key], block)
            result[key] = dict(ms=elapsed, chars=len(normalize(text)))
            if os.environ.get('ECHO_ASR_PREVIEW') == '1':
                result[key]['preview'] = re.sub(r'[0-9]{6,}', '[隐藏]', text)[:65]
        print('PAIR', json.dumps(result, ensure_ascii=False), flush=True)


def reference(pad=False):
    from live_refine import test_audio, distance
    engines = models()
    totals = dict(chars=0, sv=0, qw=0)
    for i, (phrase, raw) in enumerate(test_audio()):
        pcm = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768
        if pad:
            pcm = np.pad(pcm, RATE // 2)
        row = dict(index=i, phrase=phrase)
        totals['chars'] += len(phrase)
        for key, engine in engines.items():
            text, _ = decode(engine, pcm)
            edits = distance(phrase, normalize(text))
            row[key] = [text, edits]
            totals[key] += edits
        print(json.dumps(row, ensure_ascii=False), flush=True)
    print(json.dumps(totals), flush=True)


if __name__ == '__main__':
    if sys.argv[1] == '--reference':
        reference('--pad' in sys.argv)
    else:
        raw = sys.stdin.buffer.read()
        compare(sys.argv[1], np.frombuffer(raw, dtype='<i2').astype(np.float32)/32768)
