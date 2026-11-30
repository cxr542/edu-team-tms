"""버리는 실험: scripts/final/*.txt → MeloTTS 음성 → 슬라이드 PNG와 합쳐 MP4.

각 장 앞뒤에 0.5초 여백, 1920px 폭, 30fps. 결과는 out/lecture.mp4
"""
import pathlib
import subprocess
import time

import torch
from melo.api import TTS

SLIDES = pathlib.Path("slides")
SCRIPTS = pathlib.Path("scripts/final")
OUT = pathlib.Path("out")


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True, capture_output=True)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"장치: {device}")

    t0 = time.time()
    model = TTS(language="KR", device=device)
    speaker = model.hps.data.spk2id["KR"]
    print(f"모델 준비: {time.time() - t0:.1f}초")

    parts = []
    for txt in sorted(SCRIPTS.glob("*.txt")):
        stem = txt.stem
        wav = OUT / f"{stem}.wav"
        t1 = time.time()
        model.tts_to_file(txt.read_text(encoding="utf-8").strip(), speaker, str(wav), speed=1.0)
        print(f"{stem} 음성: {time.time() - t1:.1f}초")

        part = OUT / f"{stem}.mp4"
        run([
            "ffmpeg", "-y", "-loop", "1", "-i", str(SLIDES / f"{stem}.png"), "-i", str(wav),
            "-af", "adelay=500:all=1,apad=pad_dur=0.5",
            "-vf", "scale=1920:-2,format=yuv420p", "-r", "30",
            "-c:v", "libx264", "-tune", "stillimage", "-c:a", "aac", "-b:a", "192k",
            "-shortest", str(part),
        ])
        parts.append(part)

    lst = OUT / "list.txt"
    lst.write_text("".join(f"file '{p.name}'\n" for p in parts))
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(OUT / "lecture.mp4")])
    print(f"전체: {time.time() - t0:.1f}초 → out/lecture.mp4")


if __name__ == "__main__":
    main()
