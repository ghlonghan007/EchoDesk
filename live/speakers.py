"""Session-only, anonymous voice clustering on finalized speech segments."""
from pathlib import Path
import numpy as np
import sherpa_onnx

MODEL = Path(__file__).resolve().parents[1] / "target/live/voice.onnx"


class Speakers:
    def __init__(self):
        cfg = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
            model=str(MODEL), num_threads=2, provider="cpu")
        self.extractor = sherpa_onnx.SpeakerEmbeddingExtractor(cfg)
        self.centres = []
        self.buffer = bytearray()

    def push(self, data, result):
        self.buffer.extend(data)
        if not result["final"]:
            return
        pcm = self.buffer
        self.buffer = bytearray()
        if result["text"]:
            result["speaker"] = self.label(pcm)

    def label(self, pcm):
        a = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        # Retain the acoustic context between speech boundaries, drop leading/trailing quiet.
        active = np.flatnonzero(np.abs(a) > 0.008)
        if len(active) < 1500 or active[-1]-active[0] < 16000:
            return 0
        a = a[max(0, active[0]-800):active[-1]+801]
        s = self.extractor.create_stream()
        s.accept_waveform(16000, a)
        s.input_finished()
        if not self.extractor.is_ready(s):
            return 0
        embedding = np.array(self.extractor.compute(s))
        embedding /= max(1e-9, np.linalg.norm(embedding))
        if self.centres:
            scores = np.stack(self.centres) @ embedding
            i = int(np.argmax(scores))
            if scores[i] >= .48:
                if scores[i] > .58:
                    merged = self.centres[i]*.84 + embedding*.16
                    self.centres[i] = merged / np.linalg.norm(merged)
                return i+1
            if scores[i] >= .38 or len(self.centres) >= 6 or len(a) < 22400:
                return 0
        self.centres.append(embedding)
        return len(self.centres)
