# Phase 2-2: Node.js 앱 Docker화

## 표준 Dockerfile 템플릿 (Node.js)

```dockerfile
FROM node:20-alpine
WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000
CMD ["node", "server.js"]
```

실무 9할이 이 모양. React/Next.js/NestJS 어떤 거든 토대는 같음.

### 한 줄씩 의미
| 줄 | 의미 |
|---|---|
| `FROM node:20-alpine` | Node.js 20 + Alpine 베이스 |
| `WORKDIR /app` | 컨테이너 안 작업 폴더. 없으면 자동 생성, 이후 모든 명령은 여기서 실행 |
| `COPY package*.json ./` | package.json + lock 파일만 먼저 복사 |
| `RUN npm install` | 의존성 설치 (느림) |
| `COPY . .` | 나머지 소스 코드 복사 |
| `EXPOSE 3000` | "이 포트 쓸게요" 메타데이터 (실제 포트 매핑은 docker run -p) |
| `CMD ["node", "server.js"]` | 컨테이너 시작 시 실행 |

## 🌟 캐싱 전략의 핵심: COPY 두 번 나누기

### 잘 짠 경우 (위 템플릿)
```
[자주 안 바뀜]   COPY package*.json ./   ← package.json은 가끔 바뀜
[느림]           RUN npm install         ← 의존성 설치
─── 캐시 경계 ────────────────────────
[자주 바뀜]      COPY . .                ← 소스 코드만 매번
```

소스만 바뀔 때 `npm install` **CACHED hit** → 빌드 30초 → 1초.

### 잘못 짠 경우
```dockerfile
COPY . .                  ← 소스+package.json 같이
RUN npm install           ← 소스 한 줄 바뀌어도 매번 30초
```

**실측 비교 (Express만 깐 미니 프로젝트):**
- 첫 빌드: 9.8초
- 소스 한 줄 바꾸고 재빌드: **1.2초** (npm install CACHED)
- 8배 차이. 실무에선 더 큼 (30초 → 1초)

## 빌드 컨텍스트와 .dockerignore

`docker build -t my-app .` 의 `.` = **현재 폴더 통째로** Docker daemon에 보냄.

만약 호스트에 `node_modules` 있으면 → 수백 MB가 컨텍스트로 전송됨.
실측: 빈 상태에선 1.12kB 전송. node_modules 있으면 100MB+.

**해결**: `.dockerignore` 파일로 제외.
```
node_modules
.git
.env
dist
*.log
```

→ Phase 2-4에서 깊이 다룸.

## 환경변수: 같은 이미지 → 다른 동작 (12-factor app)

### 핵심 원칙
> **이미지는 불변(immutable)**. 환경별 차이는 **환경변수로 주입**.

dev/staging/prod에 **똑같은 이미지**가 배포되고, 환경변수만 다름.
- ECS Task Definition의 `environment` 섹션
- k8s Deployment의 `env` / `envFrom`
- 회사가 prod/dev에 같은 이미지 쓰는 이유

### `docker run -e` 로 주입
```bash
docker run -d -p 3001:3000 \
  -e MESSAGE='Hello from CONTAINER 2!' \
  --name node-app-2 my-node-app
```

### 코드에서 읽기
```javascript
const MESSAGE = process.env.MESSAGE || 'Hello from Docker!';
```
→ 환경변수 없으면 디폴트값.

### 실측: 같은 이미지, 두 컨테이너
```
[3000] message: "Hello from Docker!"       hostname: 6d2c...   pid: 1
[3001] message: "Hello from CONTAINER 2!"  hostname: 9e3b...   pid: 1
```
이미지(`my-node-app`)는 한 번도 다시 빌드 안 함.

## hostname & PID 1

### hostname = 컨테이너 ID
- Docker가 자동으로 컨테이너의 짧은 ID를 hostname으로 설정
- k8s Pod의 hostname = Pod 이름. ECS Task도 마찬가지
- **Datadog 같은 관측 도구가 어느 인스턴스 로그인지 식별**할 때 사용

### node 프로세스가 PID 1
컨테이너 안에서 `CMD ["node", "server.js"]`로 띄운 node가 PID 1.

⚠️ **PID 1의 함정**:
- PID 1은 시그널 처리에 특수. SIGTERM(graceful shutdown)을 직접 받아야 함.
- Node.js는 SIGTERM 잘 처리하지만, 셸로 감싸면 시그널이 전달 안 됨.
- ❌ `CMD ["sh", "start.sh"]` — 셸이 PID 1, node는 자식. SIGTERM이 node에 안 감.
- ✅ `CMD ["node", "server.js"]` — node가 직접 PID 1.
- 회사에서 컨테이너가 graceful shutdown 안 되는 사고의 90%가 이 패턴.

### PID Namespace 격리 재확인
컨테이너 두 개 띄우면 **둘 다 PID 1**. 각자의 PID 공간이 격리되어 있음.
호스트에서 보면 다른 PID로 보임 — 어제 02번 노트에서 본 그림 그대로.

## 셸 안전 팁: 큰따옴표 vs 작은따옴표

### 사고 사례 (zsh)
```bash
docker run -e MESSAGE="Hello CONTAINER 2!"
# → dquote> 프롬프트로 빠짐
```
zsh에서 큰따옴표 안의 `!`는 **history expansion** 트리거.

### 안전한 방법
- 변수 치환 필요 없으면 **작은따옴표 디폴트**: `'Hello CONTAINER 2!'`
- `!`, `$`, `` ` ``, `\` 같은 특수문자 들어가면 무조건 작은따옴표

## Dockerfile 파일명 컨벤션

- ✅ `Dockerfile` (대문자 D)
- ❌ `dockerfile` (소문자) — macOS는 동작할 수 있지만 Linux에선 안 먹힘
- 환경별 분리: `Dockerfile.dev`, `Dockerfile.prod`
- ignore 파일: `.dockerignore` (점 + 소문자)

## 핵심 한 줄

> 의존성 파일을 먼저 복사하고 의존성 설치한 뒤 소스 코드를 복사하면, 소스만 바뀔 때 무거운 의존성 설치 단계가 캐시에서 재사용된다. 이미지는 불변이고, 환경별 차이는 환경변수로 주입한다.

## Q&A 메모

**Q: 첫 빌드는 9.8초인데 왜 두 번째는 1.2초?**
A: package.json 안 바뀌면 `RUN npm install`이 CACHED hit. 가장 무거운 단계가 0초가 됨. 입력(이전 레이어 + 명령)이 같으면 결과도 캐시.

**Q: 같은 이미지로 두 컨테이너 띄우면 뭐가 다른가?**
A: 환경변수, hostname(컨테이너 ID), 호스트에서 본 PID, 마운트된 볼륨 등. 컨테이너 안에서 본 PID는 둘 다 1 (PID Namespace 격리).

**Q: `EXPOSE 3000` 없으면 안 도나?**
A: 동작은 함. `EXPOSE`는 메타데이터/문서화 목적. 실제 포트 매핑은 `docker run -p` 가 함.
