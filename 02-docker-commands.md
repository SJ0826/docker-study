# Phase 1-2: Docker 핵심 명령어 실습

## 6개 핵심 명령어

| 명령어 | 용도 | 자주 쓰는 옵션 |
|--------|------|---------------|
| `docker run` | 이미지로 컨테이너 생성+실행 | `-d`, `-p`, `--name` |
| `docker ps` | 돌고 있는 컨테이너 보기 | `-a` (종료된 것까지) |
| `docker stop` | 돌고 있는 컨테이너 멈춤 | |
| `docker rm` | 컨테이너 삭제 | `-f` 강제 |
| `docker logs` | 로그 보기 | `-f`, `--tail N`, `-t` |
| `docker exec` | 컨테이너 안에 진입 | `-it bash` |

## docker run 동작 흐름

```
1. 로컬에 이미지 있어?
   ├─ YES → 다음으로
   └─ NO  → Docker Hub에서 pull
              ↓
2. 그 이미지로 컨테이너 인스턴스 생성
              ↓
3. 컨테이너 실행
```

→ `pull + create + start`를 한 번에.

## 자주 쓰는 옵션

### `-d` (detached)
- 백그라운드 실행. 안 붙이면 터미널이 컨테이너에 붙어버림.
- 실무에선 거의 항상 사용.

### `-p 호스트포트:컨테이너포트`
- 포트 매핑. 컨테이너는 기본적으로 외부와 격리되어 있어 매핑 필요.
- 예: `-p 8080:80` → 내 Mac:8080 ↔ 컨테이너:80

### `--name`
- 컨테이너 이름 지정. 안 붙이면 `epic_einstein` 같은 랜덤 이름.

### `-it` (with exec)
- `-i` interactive (입력 받기)
- `-t` TTY (터미널 모드)
- 셸로 들어갈 땐 거의 항상 같이 사용.

## Docker는 클라이언트-서버 구조

```
[ 너의 터미널 ]              [ Docker daemon ]
  docker run     ───소켓통신──→  실제로 이미지 받고
                                컨테이너 띄움
```

- `docker` 명령어 = 클라이언트 (CLI)
- Docker daemon (`dockerd`) = 서버 (실제 컨테이너 띄우는 놈)
- Mac/Windows: Docker Desktop이 켜져 있어야 daemon 동작
- Linux 서버 (EC2): daemon이 직접 도는 게 일반적

EC2 SSH 접속 시: client/daemon 둘 다 EC2에서 돎. 내 Mac은 그냥 거울.

## Exit Code 의미

| Code | 의미 |
|------|------|
| 0 | 정상 종료 ✅ |
| 1~125 | 프로그램 자체 에러 |
| 126 | 명령어 실행 권한 없음 |
| 127 | 명령어 못 찾음 |
| 130 | Ctrl+C (SIGINT) |
| 137 | SIGKILL — **OOM(메모리 부족)일 때 자주 봄** |
| 143 | SIGTERM (정상 종료 시그널) |
| 255 | 비정상 종료 (Docker daemon 강제 종료 등) |

`docker stop` 흐름: SIGTERM 보냄 → 10초 대기 → 안 끝나면 SIGKILL (137)

## stdout / stderr

모든 프로그램은 3개의 기본 입출력 채널을 가짐:
- `stdin` (0): 입력
- `stdout` (1): 일반 출력 (`console.log`)
- `stderr` (2): 에러 출력 (`console.error`)

### Docker 로그의 정체
- 컨테이너 안 앱이 stdout/stderr로 뱉은 모든 것 = `docker logs`에 보임
- 파일에 쓴 로그는 안 보임! → 컨테이너 환경에선 무조건 stdout으로

### Datadog 흐름 (회사 환경)
```
앱 console.log
  ↓
stdout/stderr
  ↓ (Docker 캡처)
log driver
  ↓
파일 저장
  ↓
Datadog Agent (각 노드에 떠있음)
  ↓
📡 Datadog 서버 → 웹UI
```
→ **stdout으로 안 뱉으면 Datadog에도 안 보임!**

## 가장 자주 쓰는 디버깅 패턴 (실무)

```bash
# 1. 컨테이너 상태 확인
docker ps -a

# 2. 로그로 원인 파악
docker logs -f --tail 100 컨테이너이름

# 3. 컨테이너 안 들어가서 확인
docker exec -it 컨테이너이름 bash

# 4. (컨테이너 안에서) 환경변수, 파일, 프로세스 확인
env
ls /etc/...
cat /proc/1/cmdline

# 5. 호스트에서 프로세스 보기 (안 들어가도 됨)
docker top 컨테이너이름
```

---

## 실습에서 만난 것들

### nginx 컨테이너 띄우기
```bash
docker run -d -p 8080:80 --name my-nginx nginx
```
→ 브라우저 `localhost:8080`에서 "Welcome to nginx!" 확인.

### 컨테이너 안에 들어가본 결과
- 베이스 OS = **Debian 13 "Trixie"** (nginx:latest는 Debian 기반)
- 더 가벼운 버전: `nginx:alpine` (~50MB vs Debian ~200MB)
- `ps`, `curl` 같은 기본 도구가 **없을 수 있음** (이미지 최적화 때문)
  - 우회: `apt install procps`, `/proc/` 직접 보기, 또는 호스트에서 `docker top`

### 컨테이너 안 프로세스 구조
```
PID 1     nginx master   ← 컨테이너의 메인 프로세스
PID 22~33 nginx worker   ← 실제 요청 처리 (CPU 코어 수만큼)
PID 46    bash           ← docker exec로 들어왔을 때 추가됨
```

### PID Namespace 격리
- **컨테이너 안에서 본 PID** = 1 (master), 22~33 (worker)
- **호스트에서 본 같은 프로세스 PID** = 621 (master), 663~674 (worker)
- 같은 프로세스인데 보는 위치에 따라 PID가 다름 → 이게 격리의 핵심

## 헷갈리기 쉬운 것

- `docker rm` (컨테이너 삭제) vs `docker rmi` (이미지 삭제)
- `docker run` (새로 생성) vs `docker start` (이미 있는 거 재실행)
- `docker stop` (graceful, 10초 대기 후 강제) vs `docker kill` (즉시 SIGKILL)
- `docker logs -f` 빠져나올 때 Ctrl+C → **로그 보기를 멈추는 거지 컨테이너를 멈추는 게 아님**
- `docker exec` 옵션 `-it` 빼먹으면 → 셸이 즉시 종료됨

## arm64 vs amd64 (실무 함정)

- Mac (Apple Silicon) = arm64
- EC2 (대부분) = amd64/x86_64
- Mac에서 빌드한 이미지를 EC2에 그대로 올리면 안 돌 수 있음
- 해결: `docker buildx`로 멀티 아키텍처 빌드 (Phase 2)

## 핵심 한 줄

> Docker는 클라이언트-서버 구조이고, 컨테이너는 호스트와 PID/네트워크/파일시스템이 격리된 채 호스트 커널 위에서 도는 프로세스다.
