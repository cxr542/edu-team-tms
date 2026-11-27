# 아카데미 스튜디오 — 서버 맛보기 실험 절차 (버리는 실험)

작성 2026-11-27. 설계 문서: `docs/superpowers/specs/2026-11-27-academy-studio-lecture-video-design.md`

## 이 실험이 답할 질문

1. 엔진이 도는 Docker(WSL `docker-host`)에서 **GPU(RTX 4060 Ti 8GB)를 쓸 수 있나?**
2. 슬라이드 그림만 보고 쓴 **한국어 강의 대본**이 쓸 만한가? 어떤 모델이 나은가?
   (`qwen3-vl:4b` / `qwen3-vl:8b` / `gemma4:e4b`, 각각 슬라이드 3장)
3. **MeloTTS 한국어 음성**을 강의에 써도 될 만큼 자연스러운가?
4. 슬라이드 3장 기준 **걸리는 시간**(대본·음성·영상)과 **GPU 메모리**는 얼마인가?

여기서 만든 코드는 버린다. 결과(위 4개 답)만 설계 문서로 가져간다.

## 지켜야 할 선

- 운영 엔진 폴더 `/root/ppt-academizer`와 그 compose는 **건드리지 않는다**. 실험은 `/root/studio-spike`에서만 한다.
- 실험 컨테이너 이름은 모두 `spike-`로 시작한다. 정리할 때 이 이름만 지운다.
- 포트는 밖에 열지 않는다(`127.0.0.1`에만 묶음). Funnel 설정도 건드리지 않는다.
- 메모리 상한을 둔다: Ollama 10GB, 음성 8GB. 대본 단계와 음성 단계는 **동시에 돌리지 않는다**.
- **업무 시간 외**에 한다. 1단계에서 Docker를 재시작하면 운영 엔진이 잠깐(수십 초) 끊긴다.
- 각 단계 전후로 운영 엔진 상태를 확인한다:
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8765/health
  ```
  200이 아니면 그 자리에서 멈추고 `docker rm -f $(docker ps -aq --filter name=spike-)`로 실험 컨테이너를 지운 뒤 알려 주세요.
- 모든 명령은 **`okestro` 계정의 `docker-host` 배포판 셸**에서 root로 실행한다(엔진 관리할 때와 같은 곳).

## 준비물

- 이 폴더의 파일 4개: `README.md`, `make_script.py`, `Dockerfile.tts`, `tts_and_video.py`
- 슬라이드 그림 3장: 평소 쓰는 PPT에서 **표·그림이 있는 장, 글만 있는 장, 다이어그램이 있는 장**을 골라
  PowerPoint의 "내보내기 → PNG"로 저장하고 이름을 `01.png`, `02.png`, `03.png`로 바꾼다.
  (LibreOffice 변환은 이번 실험 범위가 아니다. 대본과 음성 품질만 본다.)

## 0단계 — 파일 옮기기 (Mac에서)

이 폴더에 `slides/` 폴더를 만들고 PNG 3장을 넣은 뒤, Mac 터미널에서:

```bash
scp -i ~/.ssh/okestro_server -r docs/superpowers/spikes/2026-11-27-academy-studio user@100.67.169.32:/C:/studio-spike
```

그다음 `docker-host` 셸에서:

```bash
mkdir -p /root/studio-spike && cp -r /mnt/c/studio-spike/. /root/studio-spike/ && ls /root/studio-spike /root/studio-spike/slides
```

`/mnt/c/studio-spike`를 읽을 수 없다고 나오면(권한), Windows에서 `C:\studio-spike` 폴더 속성 → 보안에
`okestro` 읽기 권한을 주세요.

## 1단계 — GPU가 보이는지 확인 (읽기만)

```bash
/usr/lib/wsl/lib/nvidia-smi
docker info 2>/dev/null | grep -i -E 'runtimes|default runtime'
command -v nvidia-ctk || echo "nvidia-ctk 없음"
free -h; df -h /
```

- `nvidia-smi`에 RTX 4060 Ti가 보이면 WSL까지는 GPU가 넘어온 것이다.
- `Runtimes`에 `nvidia`가 있으면 **2단계는 건너뛴다.**
- 결과 화면을 그대로 보내 주세요.

## 2단계 — NVIDIA 컨테이너 도구 설치 (없을 때만, 업무 시간 외)

```bash
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey \
  | gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
  | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
  > /etc/apt/sources.list.d/nvidia-container-toolkit.list
apt-get update && apt-get install -y nvidia-container-toolkit
cp /etc/docker/daemon.json /root/daemon.json.bak-20261127 2>/dev/null || echo "daemon.json 없었음"
nvidia-ctk runtime configure --runtime=docker
```

Docker 재시작 (여기서 운영 엔진이 잠깐 끊긴다):

```bash
systemctl restart docker || service docker restart
sleep 15; curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8765/health
```

200이 안 나오면 엔진을 다시 올린다(엔진 설정은 바꾸지 않고 다시 띄우기만):

```bash
cd /root/ppt-academizer/deploy/self-host && docker compose up -d && cd -
```

GPU 확인:

```bash
docker run --rm --gpus all --name spike-gpucheck nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi
```

RTX 4060 Ti가 보이면 성공. **안 보이면 여기서 멈추고** 화면을 보내 주세요(이후 단계는 CPU로 돌리면 의미가 달라진다).

되돌리기: `cp /root/daemon.json.bak-20261127 /etc/docker/daemon.json`(백업이 없었으면 파일 삭제) 후 Docker 재시작.

## 3단계 — 대본 만들기 (Ollama)

```bash
docker run -d --name spike-ollama --gpus all --memory 10g \
  -p 127.0.0.1:11434:11434 -v /root/studio-spike/ollama:/root/.ollama ollama/ollama
```

모델 받기 (약 3~6GB씩, 정확한 태그는 받기 전에 https://ollama.com/library 에서 확인):

```bash
docker exec spike-ollama ollama pull qwen3-vl:4b
docker exec spike-ollama ollama pull qwen3-vl:8b
docker exec spike-ollama ollama pull gemma4:e4b
```

대본 생성 (모델마다 슬라이드 3장, 걸린 시간이 함께 찍힌다):

```bash
cd /root/studio-spike
for m in qwen3-vl:4b qwen3-vl:8b gemma4:e4b; do
  docker run --rm --network host -v "$PWD":/work -w /work python:3.12-slim \
    python make_script.py --model "$m"
done
```

실행 중에 Windows 쪽에서 `nvidia-smi`를 한 번 찍어 GPU 메모리 사용량을 봐 두세요.

결과는 `scripts/<모델이름>/01.txt …`에 생긴다. 세 모델의 대본을 읽어 보고:

- 가장 나은 모델의 대본을 `scripts/final/`에 복사하고, 강사처럼 손볼 데가 있으면 고친다.
  ```bash
  mkdir -p scripts/final && cp scripts/qwen3-vl_8b/*.txt scripts/final/   # 고른 모델로 바꾸기
  ```

끝나면 Ollama를 멈춘다(GPU 메모리 비우기):

```bash
docker stop spike-ollama
```

## 4단계 — 음성과 영상 (MeloTTS + ffmpeg)

이미지 만들기 (처음 한 번, 수 분~십여 분):

```bash
cd /root/studio-spike && docker build -f Dockerfile.tts -t spike-tts .
```

빌드가 실패하면 마지막 50줄을 보내 주세요. 여기서 막히는 것도 실험 결과다.

실행:

```bash
docker run --rm --gpus all --memory 8g --name spike-tts \
  -v /root/studio-spike:/work -w /work spike-tts python tts_and_video.py
```

결과: `out/01.wav …`와 `out/lecture.mp4`. Mac으로 가져와 들어 본다:

```bash
cp /root/studio-spike/out/lecture.mp4 /mnt/c/studio-spike/
```

```bash
scp -i ~/.ssh/okestro_server "user@100.67.169.32:/C:/studio-spike/lecture.mp4" ~/Desktop/
```

## 5단계 — 정리

```bash
docker rm -f $(docker ps -aq --filter name=spike-) 2>/dev/null
docker rmi spike-tts ollama/ollama nvidia/cuda:12.4.1-base-ubuntu22.04 python:3.12-slim 2>/dev/null
rm -rf /root/studio-spike
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8765/health
```

Windows의 `C:\studio-spike`도 지운다. NVIDIA 컨테이너 도구는 본 개발에서 다시 쓰므로 남겨 둔다
(지우려면 `apt-get remove nvidia-container-toolkit` + daemon.json 되돌리기).

## 결과로 알려 줄 것

| 항목 | 기록 |
|---|---|
| 컨테이너에서 GPU 보임? | 예 / 아니오 |
| 모델별 장당 대본 시간 (첫 장 제외) | 4b: _초, 8b: _초, gemma: _초 |
| 모델별 대본 느낌 (그대로 쓸 만 / 손보면 됨 / 못 씀) | |
| 실행 중 GPU 메모리 최대 | _GB |
| MeloTTS 음성 느낌 | |
| 음성+영상 시간 (3장) | _초 |
| 운영 엔진이 끊긴 적 | 2단계 재시작 외 없음 / 있음 |
