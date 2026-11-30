"""버리는 실험: 슬라이드 PNG를 Ollama 비전 모델에 보내 한국어 강의 대본을 만든다.

표준 라이브러리만 쓴다. 사용: python make_script.py --model qwen3-vl:8b
"""
import argparse
import base64
import json
import pathlib
import re
import time
import urllib.request

PROMPT = """당신은 IT 교육 강사입니다. 이 슬라이드 한 장을 수강생에게 설명하는 강의 대본을 한국어로 쓰세요.
- 4~7문장, 말하듯 자연스럽게, 존댓말("~입니다", "~해요" 섞어도 됨)
- "이 슬라이드는" 같은 표현으로 시작하지 말 것
- 슬라이드에 없는 사실을 지어내지 말 것. 표·그림이 있으면 핵심만 짚을 것
- 대본 본문만 출력 (제목, 머리말, 따옴표, 목록 기호 없이)"""


def ask(host: str, model: str, png: pathlib.Path) -> str:
    body = {
        "model": model,
        "stream": False,
        "messages": [{
            "role": "user",
            "content": PROMPT,
            "images": [base64.b64encode(png.read_bytes()).decode()],
        }],
        "options": {"temperature": 0.4},
    }
    req = urllib.request.Request(
        f"{host}/api/chat",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=600) as resp:
        text = json.load(resp)["message"]["content"]
    return re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--model", required=True)
    p.add_argument("--host", default="http://127.0.0.1:11434")
    args = p.parse_args()

    out_dir = pathlib.Path("scripts") / re.sub(r"[^\w.-]", "_", args.model)
    out_dir.mkdir(parents=True, exist_ok=True)
    slides = sorted(pathlib.Path("slides").glob("*.png"))
    if not slides:
        raise SystemExit("slides/ 폴더에 PNG가 없습니다")

    for png in slides:
        t0 = time.time()
        text = ask(args.host, args.model, png)
        secs = time.time() - t0
        (out_dir / f"{png.stem}.txt").write_text(text + "\n", encoding="utf-8")
        print(f"[{args.model}] {png.name}: {secs:.1f}초, {len(text)}자")


if __name__ == "__main__":
    main()
