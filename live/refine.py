"""Optional local second pass. Keep only the current utterance in memory."""
from pathlib import Path

import numpy as np
import sherpa_onnx

MODEL = Path(__file__).resolve().parents[1] / 'target/live/sensevoice'


class Refiner:
    def __init__(self):
        self.engine = sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=str(MODEL / 'model.int8.onnx'), tokens=str(MODEL / 'tokens.txt'),
            language='zh', use_itn=False, num_threads=2)
        self.segment = bytearray()

    def push(self, block, result):
        self.segment.extend(block)
        if not result['final']:
            return
        raw, self.segment = self.segment, bytearray()
        if len(raw) < 16000:
            return
        samples = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768
        if np.count_nonzero(np.abs(samples) > 0.008) < 800:
            return
        stream = self.engine.create_stream()
        stream.accept_waveform(16000, samples)
        self.engine.decode_stream(stream)
        text = stream.result.text.strip()
        if text:
            result['text'] = text
            result['refined'] = True
