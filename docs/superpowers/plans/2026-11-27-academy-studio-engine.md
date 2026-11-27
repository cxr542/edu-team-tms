# 아카데미 스튜디오 1단계 — 엔진(ppt-academizer) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ppt-academizer 엔진에 `/lecture/*` API를 추가한다. 이 API는 .pptx에서 슬라이드 그림과 강의 대본 초안을 만들고, 강사가 확인한 대본을 받아 AI 음성 MP4를 돌려준다.

**Architecture:**
- 엔진(FastAPI, Python 3.12)에 `core/lecture/` 패키지와 `api/lecture_routes.py`를 추가한다.
- 대본은 별도 compose 서비스 **Ollama**(`gemma4:e4b`)를 HTTP로 부른다.
- 음성도 별도 compose 서비스 **tts**를 HTTP로 부른다. tts는 Python 3.10 + MeloTTS로 만든 작은 FastAPI 서버다.
- 그림 변환과 영상 합치기는 엔진 컨테이너 안의 LibreOffice, pdftoppm, ffmpeg로 한다.
- 작업은 엔진 프로세스 안에서 비동기로 돈다. 아카데미화와 따로, 동시에 1개만 돈다.

**Tech Stack:** FastAPI, python-pptx, LibreOffice(headless), poppler-utils(pdftoppm), ffmpeg, Ollama, MeloTTS-Korean, pytest

**Spec:** `edu-team-tms/docs/superpowers/specs/2026-11-27-academy-studio-lecture-video-design.md`
(실험 기록: `edu-team-tms/docs/superpowers/spikes/2026-11-27-academy-studio/`)

**저장소와 작업 위치:**
- 엔진 저장소 `~/Development/cxr542-workspace/ppt-academizer`의 `origin/main`(v1.8.13)에서 새 브랜치 `feat/lecture-video`를 만든다.
- 그 저장소의 메인 체크아웃에는 다른 작업의 변경 파일이 있다. 그래서 **새 worktree에서 작업**한다.

## Global Constraints

- 외부 AI API를 쓰지 않는다. 대본은 Ollama, 음성은 사내 tts 서비스로만 만든다. `GEMINI_API_KEY`와 `llm_configured`는 그대로 둔다.
- 기존 경로 `/academize`, `/wizard/preview`, `/analyze`와 `api/isolation.py`의 동작은 바꾸지 않는다.
- 오류 응답에는 트레이스백을 넣지 않는다. `api.errors.internal_server_error`를 쓴다.
- 대본 모델 기본값은 `gemma4:e4b`다. 환경변수 `LECTURE_SCRIPT_MODEL`로 바꿀 수 있다.
- 강의영상 작업은 별도 제한으로 **동시 1개**만 돈다. 작업 파일은 **24시간** 뒤 지운다.
- 영상 규칙
  - 1920×1080, H.264/AAC, 30fps
  - 슬라이드 앞뒤 여백 **0.5초**, 이음새 오디오 페이드 **30ms**
  - 대본이 빈 슬라이드는 **3초 무음**
- 토큰
  - 형식: `v1.<만료 epoch ms>.<hex HMAC-SHA256(secret, "v1.<만료 epoch ms>")>`
  - 비밀키: 환경변수 `STUDIO_TOKEN_SECRET`
  - 최대 유효 기간: **2시간**
  - TMS와 같은 테스트 벡터를 쓴다: secret `test-secret`, 만료 `1767225600000` → `v1.1767225600000.2f940389caeb8198e5d5bf6960cdbc4215924f58a95021f65e45d0123feb57ba`
- GPU 서비스(ollama, tts)는 compose에서 `runtime: nvidia`와 `NVIDIA_VISIBLE_DEVICES=all`을 쓴다. `deploy.resources.devices`(`--gpus`)는 서버 Docker를 재시작하기 전까지 동작하지 않는다.
- 서버 이미지 갱신과 `.env` 설정은 사용자가 직접 한다. 이 계획은 코드와 문서까지만 다룬다.

## Review Focus

1. **슬라이드가 아주 많은 덱(예: 120장)**: 서버를 오래 붙잡지 말고 업로드 단계에서 400으로 거절한다(`LECTURE_MAX_SLIDES`, 기본 60). → Task 8 테스트
2. **노트도 글자도 없는 슬라이드(그림만 있는 장)**: 대본 생성이 실패하지 않고 그림만으로 대본을 쓴다. 강사가 대본을 비워 확인하면 3초 무음이 된다. → Task 3, Task 5 테스트
3. **Ollama나 tts가 꺼져 있음**: 작업이 `failed`가 되고, 화면에 보여 줄 오류 코드가 남는다. 엔진 전체는 멀쩡하다. `/health`의 `lecture_configured`가 false가 된다. → Task 6, Task 8 테스트
4. **render에 대본 개수가 슬라이드 수와 다르게 오거나, 아직 대본 준비가 안 된 작업에 render를 보냄**: 422/409로 거절하고 작업 상태는 그대로 둔다. → Task 6, Task 8 테스트
5. **한국어 숫자 읽기 경계값**: "20%에서 30%까지", "99%", "3일 → 5분", "2.5배", "10,000원"을 한글 읽기로 바꾼다. 실험에서 실제로 틀렸던 경우들이다. → Task 1 테스트

---

### Task 1: 음성용 텍스트 변환 (읽는 법 사전 + 숫자 읽기)

**Files:**
- Create: `core/lecture/__init__.py` (빈 파일)
- Create: `core/lecture/speech_text.py`
- Create: `config/pronunciation.json`
- Test: `tests/test_lecture_speech_text.py`

**Interfaces:**
- Produces:
  - `load_pronunciation(path: Path | None = None) -> list[tuple[str, str]]`: 기본 경로는 `<repo>/config/pronunciation.json`, 형식은 `[{"from": "...", "to": "..."}]`이다. 긴 `from`이 먼저 오도록 정렬해서 돌려준다.
  - `apply_pronunciation(text: str, entries: list[tuple[str, str]]) -> str`
  - `sino_korean(n: int) -> str`
  - `read_numbers(text: str) -> str`
  - `to_speech_text(script: str, entries: list[tuple[str, str]]) -> str`: 사전을 먼저 적용하고, 그다음 숫자를 바꾼다.

- [ ] **Step 1: `config/pronunciation.json`을 만든다.** 실험 사전과 같은 내용이다.
  - FinOps→핀옵스, FinOp→핀옵스, AIOps→에이아이옵스, AIOP→에이아이옵스, AIOp→에이아이옵스
  - REST API→레스트 에이피아이, API→에이피아이, GraphQL→그래프큐엘, SDK→에스디케이
  - CMP→씨엠피, CSP→씨에스피, Abstraction→앱스트랙션

- [ ] **Step 2: 실패하는 테스트를 쓴다.**

```python
from core.lecture.speech_text import apply_pronunciation, load_pronunciation, read_numbers, sino_korean, to_speech_text

def test_sino_korean():
    cases = {0: "영", 3: "삼", 10: "십", 11: "십일", 20: "이십", 99: "구십구", 100: "백",
             105: "백오", 1000: "천", 10000: "만", 12345: "만이천삼백사십오", 30000: "삼만"}
    for n, want in cases.items():
        assert sino_korean(n) == want

def test_read_numbers_units():
    assert read_numbers("지출의 20%에서 30%까지") == "지출의 이십 퍼센트에서 삼십 퍼센트까지"
    assert read_numbers("20~30% 절감") == "이십에서 삼십 퍼센트 절감"
    assert read_numbers("3일 걸리던 일이 5분으로, 99% 단축") == "삼 일 걸리던 일이 오 분으로, 구십구 퍼센트 단축"
    assert read_numbers("2.5배") == "이 점 오 배"
    assert read_numbers("10,000원") == "만 원"
    assert read_numbers("숫자 없음") == "숫자 없음"

def test_pronunciation_longest_first():
    entries = load_pronunciation()
    assert apply_pronunciation("FinOps와 FinOp", entries) == "핀옵스와 핀옵스"
    assert apply_pronunciation("REST API와 API", entries) == "레스트 에이피아이와 에이피아이"
    assert apply_pronunciation("CMP를 도입", entries) == "씨엠피를 도입"

def test_to_speech_text_keeps_original_untouched():
    src = "CMP 도입으로 20% 절감"
    assert to_speech_text(src, load_pronunciation()) == "씨엠피 도입으로 이십 퍼센트 절감"
    assert src == "CMP 도입으로 20% 절감"
```

- [ ] **Step 3: 테스트가 실패하는지 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_speech_text.py -v`
  - 기대: 모듈이 없어서 FAIL

- [ ] **Step 4: `core/lecture/speech_text.py`를 구현한다.**
  - 숫자 읽기 규칙
    - 숫자 안의 쉼표는 지운다.
    - 단위가 붙은 숫자는 숫자와 단위 사이에 한 칸을 띄운다.
    - `%`는 "퍼센트"로 읽는다.
    - 소수점은 "점" 뒤에 숫자를 한 자리씩 읽는다.
    - `A~B%`는 "A에서 B 퍼센트"로 읽는다.
  - 한자어 숫자 단위(일·분·초·년·월·배·장·원·명·회·개월)를 붙여 읽는다.
  - 고유어 수사(세 시간, 두 개)는 다루지 않는다. 숫자로 남기면 MeloTTS가 그대로 읽는다.

- [ ] **Step 5: 테스트가 통과하는지 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_speech_text.py -v`
  - 기대: PASS

- [ ] **Step 6: 커밋한다.**

```bash
git add core/lecture/__init__.py core/lecture/speech_text.py config/pronunciation.json tests/test_lecture_speech_text.py
git commit -m "feat(lecture): speech text with pronunciation dictionary and Korean number reading"
```

### Task 2: 슬라이드 그림과 원문 텍스트 추출

**Files:**
- Create: `core/lecture/slides.py`
- Test: `tests/test_lecture_slides.py`

**Interfaces:**
- Consumes: `engine/office/soffice.py`의 `run_soffice(args, **kwargs)`. `PYTHONPATH`에 `engine`이 들어 있어서 `from office.soffice import run_soffice`로 가져온다.
- Produces:
  - `@dataclass SlideText(index: int, title: str, text: str, notes: str)`: `index`는 1부터 센다.
  - `extract_slide_texts(pptx: Path) -> list[SlideText]`
  - `render_slide_pngs(pptx: Path, out_dir: Path, run=subprocess.run, soffice=run_soffice) -> list[Path]`: 결과 파일 이름은 `out_dir/01.png`, `02.png`… 이다.
  - `count_slides(pptx: Path) -> int`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** 테스트 안에서 python-pptx로 3장짜리 덱을 만든다.
  - 1장: 제목 "개념"과 본문 "FinOps 20%"
  - 2장: 노트 "노트 우선"
  - 3장: 빈 슬라이드

```python
def test_extract_slide_texts(tmp_path):
    deck = make_deck(tmp_path)  # 위 3장
    slides = extract_slide_texts(deck)
    assert [s.index for s in slides] == [1, 2, 3]
    assert slides[0].title == "개념" and "FinOps 20%" in slides[0].text
    assert slides[1].notes == "노트 우선"
    assert slides[2].text == "" and slides[2].notes == ""

def test_render_slide_pngs_calls_soffice_then_pdftoppm(tmp_path):
    calls = []
    def fake_soffice(args, **kw):
        calls.append(("soffice", args)); (tmp_path / "out" / "deck.pdf").write_bytes(b"%PDF")
    def fake_run(cmd, **kw):
        calls.append(("run", cmd))
        for i in (1, 2, 3): (tmp_path / "out" / f"page-{i}.png").write_bytes(b"png")
    ...
    pngs = render_slide_pngs(deck, tmp_path / "out", run=fake_run, soffice=fake_soffice)
    assert [p.name for p in pngs] == ["01.png", "02.png", "03.png"]
    assert calls[0][1][:3] == ["--headless", "--convert-to", "pdf"]
    assert calls[1][1][0] == "pdftoppm" and "-png" in calls[1][1] and "-scale-to-x" in calls[1][1]
```

  실제 LibreOffice로 그림을 뽑는 통합 테스트도 하나 둔다. `shutil.which("soffice")`가 없으면 건너뛴다(`pytest.mark.skipif`).

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_slides.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - `soffice --headless --convert-to pdf --outdir <out_dir>`로 PDF를 만든다.
  - `pdftoppm -png -scale-to-x 1920 -scale-to-y 1080 <pdf> <out_dir>/page`로 페이지별 PNG를 만든다.
  - 만든 PNG를 번호순으로 정렬해 `NN.png`로 이름을 바꾼다.
  - 제목은 제목 자리표시자(placeholder)에서 가져오고, 없으면 첫 텍스트 줄을 쓴다.

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_slides.py -v`
  - 기대: PASS. soffice가 없으면 통합 테스트는 SKIP이다.

- [ ] **Step 5: 커밋한다.**

```bash
git add core/lecture/slides.py tests/test_lecture_slides.py
git commit -m "feat(lecture): render slide PNGs and extract slide text and notes"
```

### Task 3: 대본 생성 (Ollama)

**Files:**
- Create: `core/lecture/script_writer.py`
- Test: `tests/test_lecture_script_writer.py`

**Interfaces:**
- Consumes: Task 2의 `SlideText`
- Produces:
  - `build_prompt(slide: SlideText, prev_title: str, next_title: str) -> str`
  - `class OllamaClient(base_url: str | None = None, model: str | None = None, timeout: float = 300)`
    - `chat(prompt: str, image_png: bytes) -> str`
    - 기본값: `OLLAMA_URL` 환경변수, 없으면 `http://ollama:11434`. `LECTURE_SCRIPT_MODEL` 환경변수, 없으면 `gemma4:e4b`.
  - `write_script(png: Path, slide: SlideText, prev_title: str, next_title: str, client: OllamaClient) -> str`

- [ ] **Step 1: 실패하는 테스트를 쓴다.**

```python
def test_prompt_carries_source_text_and_rules():
    p = build_prompt(SlideText(3, "비용 효율화", "FinOps 20~30% 절감", ""), "통합 인터페이스", "결론")
    assert "FinOps 20~30% 절감" in p
    assert "그림의 글자가 깨져 보이면 원문 텍스트를 따르세요" in p
    assert "표의 수치는 빠짐없이" in p
    assert "이 슬라이드는" in p  # 금지 표현으로 언급
    assert "통합 인터페이스" in p and "결론" in p

def test_prompt_puts_notes_first():
    p = build_prompt(SlideText(2, "t", "본문", "강사 노트"), "", "")
    assert p.index("강사 노트") < p.index("본문")
    assert "노트를 우선" in p

def test_prompt_for_image_only_slide():
    p = build_prompt(SlideText(4, "", "", ""), "", "")
    assert "원문 텍스트 없음" in p

def test_chat_strips_think_and_sends_image(monkeypatch):
    sent = {}
    def fake_urlopen(req, timeout):
        sent["body"] = json.loads(req.data)
        return io.BytesIO(json.dumps({"message": {"content": "<think>x</think> 대본입니다."}}).encode())
    monkeypatch.setattr("core.lecture.script_writer.urllib.request.urlopen", fake_urlopen)
    out = OllamaClient("http://o:11434", "gemma4:e4b").chat("p", b"PNG")
    assert out == "대본입니다."
    assert sent["body"]["model"] == "gemma4:e4b" and sent["body"]["stream"] is False
    assert sent["body"]["messages"][0]["images"] == [base64.b64encode(b"PNG").decode()]
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_script_writer.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - 프롬프트는 실험 때 쓴 `make_script.py`의 `PROMPT`를 바탕으로 한다. 거기에 다음 문장을 넣는다.
    - "그림의 글자가 깨져 보이면 원문 텍스트를 따르세요"
    - "표의 수치는 빠짐없이 다루세요"
    - "노트가 있으면 노트를 우선 반영하세요"
    - "이 슬라이드는…"으로 시작하지 말 것
  - 프롬프트에는 앞뒤 슬라이드 제목, 노트, 원문을 이 순서로 넣는다.
  - `temperature`는 0.4다. 요청은 `/api/chat`으로, `urllib`만 쓴다(새 의존성 없음).

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_script_writer.py -v`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add core/lecture/script_writer.py tests/test_lecture_script_writer.py
git commit -m "feat(lecture): draft lecture scripts with Ollama vision model"
```

### Task 4: tts 서비스와 엔진 쪽 음성 클라이언트

**Files:**
- Create: `tts/Dockerfile`, `tts/server.py`, `tts/requirements.txt`
- Create: `core/lecture/tts_client.py`
- Test: `tests/test_lecture_tts.py`

**Interfaces:**
- Produces (엔진)
  - `class Synthesizer(Protocol)`: `synthesize(text: str) -> bytes`. 결과는 WAV 바이트다.
  - `class HttpSynthesizer(base_url: str | None = None, timeout: float = 120)`: 기본값은 `LECTURE_TTS_URL` 환경변수, 없으면 `http://tts:8000`이다. `synthesize`는 `POST {base}/synthesize`에 JSON `{"text": ..., "speed": 1.0}`을 보내고, 응답 본문(audio/wav)을 돌려준다.
  - `HttpSynthesizer.healthy(timeout: float = 1.0) -> bool`: `GET {base}/health`가 200이면 True다.
- Produces (tts 서비스)
  - `create_app(model_factory: Callable[[], Any]) -> FastAPI`
  - 경로: `GET /health` → `{"ok": true, "device": "cuda"|"cpu"}`, `POST /synthesize` → `audio/wav`
  - 빈 text는 422다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - 엔진 클라이언트: `urlopen`을 가짜로 바꿔서 보낸 JSON과 받은 바이트를 확인한다.
  - tts 서버: 가짜 모델을 넣은 `create_app`을 TestClient로 확인한다. `tts_to_file`이 고정 WAV 바이트를 쓰는 가짜 모델이다.
  - `tts/server.py`는 melo를 맨 위에서 import하지 않는다. 그래야 엔진 테스트 환경(Python 3.12)에서도 import된다.

```python
def test_http_synthesizer_posts_text(monkeypatch): ...
    assert sent == {"text": "안녕하세요", "speed": 1.0} and wav == b"RIFF..."
def test_tts_app_synthesize_and_reject_empty():
    client = TestClient(create_app(lambda: FakeMelo()))
    assert client.get("/health").json()["ok"] is True
    r = client.post("/synthesize", json={"text": "안녕"}); assert r.headers["content-type"] == "audio/wav"
    assert client.post("/synthesize", json={"text": "  "}).status_code == 422
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_tts.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - `tts/Dockerfile`은 실험에서 성공한 구성을 따른다.
    - `python:3.10-slim`, apt로 `git build-essential mecab libmecab-dev`
    - `pip install --upgrade pip`, 그다음 PyPI `torch==2.4.1 torchaudio==2.4.1`
    - MeloTTS(git), `python -m unidic download`, KR 모델 미리 받기
    - `fastapi`, `uvicorn`
    - 포트 8000
  - 모델은 첫 요청 때 한 번만 만든다. `device`는 `cuda`를 쓸 수 있으면 cuda다.
  - 요청은 동시에 하나만 처리한다(`threading.Lock`).

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_tts.py -v`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add tts core/lecture/tts_client.py tests/test_lecture_tts.py
git commit -m "feat(lecture): MeloTTS service and HTTP synthesizer"
```

### Task 5: 영상 합치기 (ffmpeg)

**Files:**
- Create: `core/lecture/video.py`
- Test: `tests/test_lecture_video.py`

**Interfaces:**
- Produces:
  - `@dataclass Segment(png: Path, wav: Path | None)`: `wav`가 None이면 3초 무음 장면이다.
  - `segment_cmd(seg: Segment, out: Path) -> list[str]`
  - `concat_cmd(list_file: Path, out: Path) -> list[str]`
  - `assemble_video(segments: list[Segment], out: Path, work_dir: Path, run=subprocess.run) -> Path`

- [ ] **Step 1: 실패하는 테스트를 쓴다.**

```python
def test_segment_cmd_with_audio():
    cmd = " ".join(segment_cmd(Segment(Path("01.png"), Path("01.wav")), Path("01.mp4")))
    assert "adelay=500:all=1" in cmd and "apad=pad_dur=0.5" in cmd
    assert "afade=t=in:st=0:d=0.03" in cmd and "areverse" not in cmd
    assert "scale=1920:1080" in cmd and "yuv420p" in cmd and "-r 30" in cmd and "-shortest" in cmd

def test_segment_cmd_silent_is_three_seconds():
    cmd = segment_cmd(Segment(Path("02.png"), None), Path("02.mp4"))
    assert "anullsrc=r=44100:cl=mono" in " ".join(cmd) and cmd[cmd.index("-t") + 1] == "3"

def test_assemble_runs_each_segment_then_concat(tmp_path):
    ran = []
    assemble_video([Segment(...), Segment(...)], tmp_path / "out.mp4", tmp_path, run=lambda c, **k: ran.append(c))
    assert len(ran) == 3 and ran[-1][:5] == ["ffmpeg", "-y", "-f", "concat", "-safe"]
```

  실제 ffmpeg로 짧은 영상을 만드는 통합 테스트도 하나 둔다. `shutil.which("ffmpeg")`가 없으면 건너뛴다.

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_video.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - 오디오 필터: `adelay=500:all=1,apad=pad_dur=0.5,afade=t=in:st=0:d=0.03`
  - 끝 페이드는 `afade=t=out`으로 넣는다. 시작 시점은 ffprobe로 구한 길이에서 계산한다.
  - 비디오: `scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,format=yuv420p`, `-r 30`, `-c:v libx264 -tune stillimage`, `-c:a aac -b:a 192k`
  - concat은 `-c copy`로 이어 붙인다.
  - `run`에는 `check=True`를 넘긴다.

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_video.py -v`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add core/lecture/video.py tests/test_lecture_video.py
git commit -m "feat(lecture): assemble slide images and narration into MP4"
```

### Task 6: 작업 저장소와 파이프라인

**Files:**
- Create: `core/lecture/jobs.py`, `core/lecture/pipeline.py`
- Test: `tests/test_lecture_pipeline.py`

**Interfaces:**
- Consumes: Task 1~5의 함수와 클래스
- Produces:
  - `JobStatus = Literal["queued", "preparing", "scripts_ready", "rendering", "done", "failed"]`
  - `@dataclass Job`
    - 필드: `id: str`, `status: JobStatus`, `progress: float` (0~1), `slides: list[dict]` (`{"index", "has_notes", "script"}`), `error_code: str | None`, `created_at: float`, `dir: Path`
  - `class JobStore(root: Path, ttl_seconds: int = 86400)`
    - `create(pptx_bytes: bytes) -> Job`: `dir/source.pptx`에 저장한다.
    - `get(job_id: str) -> Job | None`
    - `save(job: Job) -> None`: `dir/job.json`에 쓴다.
    - `purge_expired(now: float) -> int`
    - `fail_interrupted() -> int`: 상태가 `queued`, `preparing`, `rendering`인 작업을 `failed`(`error_code="interrupted"`)로 바꾼다. 엔진이 시작될 때 한 번 부른다. 그래야 재시작 뒤 화면이 끝없이 폴링하지 않는다.
    - 기본 root: 환경변수 `LECTURE_JOBS_DIR`, 없으면 `/tmp/lecture-jobs`
  - `@dataclass LectureDeps`
    - 필드: `render_pngs`, `extract_texts`, `write_script`, `synthesizer: Synthesizer`, `assemble`, `pronunciation: list[tuple[str, str]]`
    - `LectureDeps.default() -> LectureDeps`: 실제 구현을 묶는다.
  - `prepare_job(store: JobStore, job_id: str, deps: LectureDeps) -> None`: 그림 → 텍스트 → 장별 대본을 만든다. 한 장마다 `progress`를 갱신하고 저장한다. 끝나면 `scripts_ready`다.
  - `render_job(store: JobStore, job_id: str, scripts: list[str], deps: LectureDeps) -> None`: 대본마다 `to_speech_text` → 음성 → 영상 순으로 처리한다. 끝나면 `done`이고, 결과는 `dir/lecture.mp4`다.
  - `class RenderRejected(Exception)`: `code` 속성은 `"not_ready"` 또는 `"count_mismatch"`다.
  - 실패하면 `status="failed"`, `error_code`는 `"script_failed"`, `"tts_failed"`, `"render_failed"`, `"convert_failed"` 중 하나다. 로그에는 예외를 남긴다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.** 모든 의존성은 가짜로 바꾼다.

```python
def test_prepare_goes_to_scripts_ready_with_progress(tmp_path): ...
    assert job.status == "scripts_ready" and job.progress == 1.0
    assert [s["script"] for s in job.slides] == ["대본1", "대본2", "대본3"]
    assert job.slides[1]["has_notes"] is True
def test_prepare_marks_failed_when_ollama_down(tmp_path): ...  # write_script가 URLError를 낸다
    assert job.status == "failed" and job.error_code == "script_failed"
def test_render_rejects_wrong_count_and_not_ready(tmp_path): ...
    with pytest.raises(RenderRejected) as e: render_job(store, jid, ["a"], deps)
    assert e.value.code == "count_mismatch" and store.get(jid).status == "scripts_ready"
def test_render_uses_speech_text_and_silence_for_empty(tmp_path): ...
    assert synth_calls == ["씨엠피 이십 퍼센트"]          # 대본 ["CMP 20%", "", ...]
    assert segments[1].wav is None
    assert job.status == "done" and (job.dir / "lecture.mp4").exists()
def test_render_marks_failed_when_tts_down(tmp_path): ...
    assert job.error_code == "tts_failed"
def test_purge_expired(tmp_path): ...
def test_fail_interrupted_after_restart(tmp_path): ...
    # preparing 상태로 저장된 작업 → 새 JobStore(같은 root).fail_interrupted() == 1
    assert store.get(jid).status == "failed" and store.get(jid).error_code == "interrupted"
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_pipeline.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.**
  - 작업 ID는 `uuid4().hex`다.
  - `render_job`은 먼저 검사한다. 상태가 `scripts_ready`가 아니면 `not_ready`, 대본 개수가 슬라이드 수와 다르면 `count_mismatch`다. 이 검사에서는 상태를 바꾸지 않는다.
  - 고친 대본은 `slides[i]["script"]`에 저장한다.

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_pipeline.py -v`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add core/lecture/jobs.py core/lecture/pipeline.py tests/test_lecture_pipeline.py
git commit -m "feat(lecture): job store and prepare/render pipeline"
```

### Task 7: 스튜디오 토큰 검증

**Files:**
- Create: `core/lecture/token.py`
- Test: `tests/test_lecture_token.py`

**Interfaces:**
- Produces:
  - `verify_studio_token(token: str, secret: str, now_ms: int) -> bool`
  - `MAX_TTL_MS = 2 * 60 * 60 * 1000`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** Global Constraints의 테스트 벡터를 쓴다.

```python
VEC = "v1.1767225600000.2f940389caeb8198e5d5bf6960cdbc4215924f58a95021f65e45d0123feb57ba"
def test_valid_vector():
    assert verify_studio_token(VEC, "test-secret", 1767225600000 - 60_000)
def test_expired():
    assert not verify_studio_token(VEC, "test-secret", 1767225600000 + 1)
def test_too_far_in_future():
    assert not verify_studio_token(VEC, "test-secret", 1767225600000 - MAX_TTL_MS - 60_001)
def test_tampered_and_wrong_secret_and_garbage():
    assert not verify_studio_token(VEC[:-1] + "0", "test-secret", 1767225500000)
    assert not verify_studio_token(VEC, "other", 1767225500000)
    for bad in ("", "v1", "v2.1.abc", "v1.x.abc"): assert not verify_studio_token(bad, "test-secret", 0)
    assert not verify_studio_token(VEC, "", 1767225500000)
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_token.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현한다.** 서명 비교에는 `hmac.compare_digest`를 쓴다.

- [ ] **Step 4: 통과를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_token.py -v`
  - 기대: PASS

- [ ] **Step 5: 커밋한다.**

```bash
git add core/lecture/token.py tests/test_lecture_token.py
git commit -m "feat(lecture): verify short-lived studio tokens"
```

### Task 8: `/lecture` API와 `/health` 연결

**Files:**
- Create: `api/lecture_routes.py`, `core/lecture/health.py`
- Modify: `api/main.py`. 라우터를 등록하고 `/health`에 `"lecture_configured"`를 추가한다. 기존 키는 그대로 둔다.
- Test: `tests/test_lecture_api.py`

**Interfaces:**
- Consumes: Task 6의 `JobStore`, `LectureDeps`, `prepare_job`, `render_job`, `RenderRejected`. Task 7의 `verify_studio_token`. Task 2의 `count_slides`. `core.upload_limits.max_upload_bytes`
- Produces:
  - `router = APIRouter(prefix="/lecture")`
  - `get_store() -> JobStore`, `get_deps() -> LectureDeps`: 테스트에서 `app.dependency_overrides`로 바꿔 끼운다.
  - `lecture_slot() -> asyncio.Semaphore`: 크기는 1이다. 아카데미화의 `api.isolation._slots`와 따로 둔다.
  - `lecture_configured() -> bool`
    - 다음이 모두 참이어야 True다: `STUDIO_TOKEN_SECRET`이 있고, `soffice`·`pdftoppm`·`ffmpeg`가 PATH에 있고, Ollama `GET /api/tags`가 1초 안에 200이고, `HttpSynthesizer().healthy()`가 True다.
    - 네트워크 확인 결과는 30초 동안 캐시한다. UptimeRobot이 5분마다 `/health`를 부르기 때문이다.

| 경로 | 성공 | 실패 |
|---|---|---|
| `POST /lecture/jobs` (multipart `file`) | 202 `{"job_id"}`. 백그라운드에서 `lecture_slot` 안에서 `asyncio.to_thread(prepare_job, …)`를 돌린다. | .pptx 아님·읽을 수 없음 400, 크기 초과 413, 슬라이드가 `LECTURE_MAX_SLIDES`(기본 60) 초과면 400 |
| `GET /lecture/jobs/{id}` | 200 `{"job_id","status","progress","slides","error_code"}` | 없음 404 |
| `GET /lecture/jobs/{id}/slides/{n}.png` | 200 image/png | 범위 밖이나 아직 없음 404 |
| `POST /lecture/jobs/{id}/render` (JSON `{"scripts": [..]}`) | 202. 백그라운드에서 `render_job`을 돌린다. | `not_ready` 409, `count_mismatch` 422 |
| `GET /lecture/jobs/{id}/video` | 200 video/mp4, `Content-Disposition: attachment; filename="lecture.mp4"` | done 전이면 404 |

- 모든 경로에 의존성 `require_studio_token`을 건다. `Authorization: Bearer <token>`이 없거나 틀리면 401이고, `STUDIO_TOKEN_SECRET`이 비어 있으면 503 `"강의영상 기능이 설정되지 않았습니다."`이다.
- 작업을 만들 때마다 `store.purge_expired(time.time())`를 부른다.
- 앱이 시작될 때(FastAPI startup 이벤트) `get_store().fail_interrupted()`를 부른다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - `TestClient(app)`로 테스트한다. `STUDIO_TOKEN_SECRET=test-secret`은 monkeypatch로 넣는다. 토큰은 테스트 안에서 HMAC으로 만든다.
  - `get_deps`는 가짜 의존성으로, `get_store`는 `tmp_path` 저장소로 바꾼다.

```python
def test_requires_token(): assert client.post("/lecture/jobs").status_code == 401
def test_unconfigured_secret_is_503(monkeypatch): ...
def test_create_poll_render_download_flow(): ...  # 202 → scripts_ready → render 202 → done → video 200
def test_rejects_non_pptx_and_too_many_slides(): ...  # 400 / 400 (LECTURE_MAX_SLIDES=2, 3장 덱)
def test_render_conflicts(): ...                  # scripts_ready 전 409, 개수 불일치 422
def test_slide_png_out_of_range_404(): ...
def test_health_has_lecture_configured_false_without_tools(monkeypatch): ...
    assert client.get("/health").json()["lecture_configured"] is False
def test_existing_health_keys_unchanged(): ...    # template_configured, llm_configured 그대로
```

- [ ] **Step 2: 실패를 확인한다.**
  - 실행: `python -m pytest tests/test_lecture_api.py -v`
  - 기대: FAIL

- [ ] **Step 3: 구현하고 `api/main.py`에 `app.include_router(router)`를 넣는다.**

- [ ] **Step 4: 전체 테스트를 돌린다.**
  - 실행: `python -m pytest tests -q`
  - 기대: 새 테스트와 기존 테스트 모두 PASS. 도구가 없는 통합 테스트만 SKIP이다.

- [ ] **Step 5: 커밋한다.**

```bash
git add api/lecture_routes.py api/main.py core/lecture/health.py tests/test_lecture_api.py
git commit -m "feat(lecture): /lecture API with token guard and health flag"
```

### Task 9: 이미지·compose·문서·버전

**Files:**
- Modify: `Dockerfile`. apt에 `libreoffice-impress poppler-utils ffmpeg`를 추가한다.
- Modify: `deploy/self-host/docker-compose.yml`
- Modify: `deploy/self-host/.env.example`. `STUDIO_TOKEN_SECRET=`를 추가하고 설명 주석을 단다.
- Modify: `deploy/self-host/README.md`. "강의영상(아카데미 스튜디오)" 절을 추가한다.
- Modify: `core/version.py` (`SERVICE_VERSION = "1.9.0"`), `CHANGELOG.md`

compose에 추가할 내용
- `ollama` 서비스
  - `image: ollama/ollama`, `runtime: nvidia`
  - `environment: NVIDIA_VISIBLE_DEVICES=all, NVIDIA_DRIVER_CAPABILITIES=compute,utility`
  - `volumes: ./ollama:/root/.ollama`, `mem_limit: 10g`, `restart: unless-stopped`
  - `ports`는 두지 않는다.
- `tts` 서비스
  - `build: ../../tts`, `runtime: nvidia`, 같은 environment
  - `mem_limit: 8g`, `restart: unless-stopped`, `ports`는 두지 않는다.
- `api` 서비스
  - environment에 `OLLAMA_URL: http://ollama:11434`, `LECTURE_TTS_URL: http://tts:8000`, `LECTURE_JOBS_DIR: /tmp/lecture-jobs`를 추가한다.
  - `depends_on`은 추가하지 않는다. GPU 서비스가 죽어도 아카데미화는 떠야 하기 때문이다.

README 절에 담을 내용
- 갱신은 `okestro` 예약 작업 방식으로 한다(SSH 계정에서 `wsl -d docker-host` 금지).
- 처음 한 번 `docker compose exec ollama ollama pull gemma4:e4b`를 실행한다.
- `.env`의 `STUDIO_TOKEN_SECRET`은 TMS Vercel 환경변수와 같은 값이어야 한다.
- 확인: `/health`의 `lecture_configured`가 true인지 본다.

- [ ] **Step 1: 파일을 수정한다.**

- [ ] **Step 2: compose 문법을 확인한다.**
  - 실행: `python -c "import yaml,sys; d=yaml.safe_load(open('deploy/self-host/docker-compose.yml')); assert {'api','ollama','tts'} <= set(d['services']); assert 'ports' not in d['services']['ollama'] and 'ports' not in d['services']['tts']; print('ok')"`
  - 기대: `ok`
  - yaml이 없으면 `docker compose -f deploy/self-host/docker-compose.yml config -q`로 대신한다.

- [ ] **Step 3: 전체 테스트를 돌린다.**
  - 실행: `python -m pytest tests -q`
  - 기대: PASS

- [ ] **Step 4: 커밋한다.**

```bash
git add Dockerfile deploy/self-host/docker-compose.yml deploy/self-host/.env.example deploy/self-host/README.md core/version.py CHANGELOG.md
git commit -m "chore(lecture): image tools, ollama/tts services, docs, v1.9.0"
```

---

## 설계 문서와 다른 점 (사용자 확인 필요)

- **MeloTTS를 엔진 이미지가 아니라 별도 `tts` 서비스로 둔다.** 설계 7.3은 "엔진 이미지에 MeloTTS 추가"였다. 하지만 엔진 이미지는 Python 3.12이고, 실험에서 MeloTTS는 Python 3.10에서만 확인했다. 서비스를 나누면 GPU도 tts와 ollama만 쓰게 되고, 엔진 이미지가 무거워지지 않는다. 승인되면 설계 문서 7.3과 4절을 이에 맞춰 고친다.
- **덱 장수 상한 `LECTURE_MAX_SLIDES` 기본 60**: 설계에 없는 값이다. 내가 정했다.
