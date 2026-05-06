# Phase 2-1: Dockerfile 작성법

## Dockerfile = 이미지를 만드는 레시피

**Dockerfile 한 줄 = 이미지의 레이어 한 개** (대략).
위에서 아래로 갈수록 위에 쌓임 = 레이어 stack 순서와 동일.

## 핵심 명령어 8개

| 명령어 | 한 줄 의미 | 시점 |
|---|---|---|
| `FROM` | 베이스 이미지 (필수, 맨 위) | 빌드 |
| `WORKDIR` | 컨테이너 안 작업 디렉토리 | 빌드 |
| `COPY` | 호스트 → 이미지로 파일 복사 | 빌드 |
| `RUN` | 빌드 시점에 명령 실행 (패키지 설치 등) | 빌드 |
| `ENV` | 환경변수 설정 | 빌드 + 런타임 |
| `EXPOSE` | "이 포트 쓸게요" 선언 (메타데이터) | 메타 |
| `CMD` | 컨테이너 시작 시 실행할 명령 (기본값, 덮어쓰기 가능) | 런타임 |
| `ENTRYPOINT` | 시작 시 실행할 명령 (덮어쓰기 어려움) | 런타임 |

### 가장 헷갈리는 짝: RUN vs CMD
- `RUN` = **이미지 만들 때** 한 번 실행 (결과가 레이어에 남음)
- `CMD` = **컨테이너 시작 시** 매번 실행 (메타데이터만)
- 비유: `RUN` = 출시 전 공장 작업, `CMD` = 사용자가 켤 때 동작

### CMD vs ENTRYPOINT
- `CMD`: `docker run 이미지 다른명령` 으로 덮어써짐
- `ENTRYPOINT`: 거의 항상 실행, 인자만 추가 가능
- 입문 단계엔 CMD만 써도 됨

## 가장 단순한 Dockerfile (실습)

```dockerfile
FROM nginx:alpine
COPY index.html /usr/share/nginx/html/index.html
```

- `CMD`, `EXPOSE` 안 적어도 OK — **베이스 이미지가 가진 걸 그대로 상속**
- 베이스 이미지의 `CMD ["nginx" "-g" "daemon off;"]`, `EXPOSE 80`이 그대로 동작

## docker build 명령

```bash
docker build -t my-first-nginx .
```

| 부분 | 의미 |
|---|---|
| `docker build` | Dockerfile 읽어서 이미지 만들기 |
| `-t my-first-nginx` | 이미지에 이름(태그) 붙이기 |
| `.` | **현재 폴더를 빌드 컨텍스트로** (점 하나 중요) |

### 빌드 컨텍스트(`.`)
현재 폴더 통째로 Docker daemon에 보내는 재료.
폴더에 `node_modules` 같은 게 있으면 GB 단위로 올라감 → `.dockerignore` 필요.

## 빌드 화면 읽기

```
[1/2] FROM docker.io/library/nginx:alpine    2.0s   ← 베이스 가져오기
[2/2] COPY index.html ...                    0.0s   ← 내 파일 추가
exporting to image
naming to docker.io/library/my-first-nginx:latest
```

- `[1/2]`, `[2/2]` = Dockerfile 줄 수만큼 step
- 각 step이 레이어 1개

### 캐싱: `CACHED` 표시
같은 Dockerfile 다시 빌드하면:
```
CACHED [1/2] FROM nginx:alpine    0.0s   ← 캐시에서
       [2/2] COPY index.html ...  0.0s   ← 새로 만들거나 캐시
```

핵심 규칙:
- 안 바뀐 step = 즉시 재사용 (`CACHED`)
- 한 줄이라도 바뀌면 → **그 줄과 그 아래 모든 줄 다시 빌드**

이게 Phase 2-4(캐싱 전략)의 토대:
**잘 안 바뀌는 건 위에, 자주 바뀌는 건 아래에**
(예: `package.json` 위 / 소스 코드 아래)

## 빌드한 이미지의 레이어 (실습 결과)

```
d046c0d3a930   COPY index.html ...        24.6kB   ← 내가 추가한 1개 레이어
<missing>      RUN apkArch=... (nginx)    50.7MB   ┐
<missing>      ENV ...                    0B       │
<missing>      ... (CMD, EXPOSE 등)       0B       │  베이스 nginx:alpine
<missing>      RUN addgroup nginx...      5.82MB   │  에서 물려받은 21개
<missing>      ADD alpine-minirootfs...   9.35MB   ┘  (Alpine OS)
```

→ 22개 레이어 중 **1개만 내가 만듦, 21개는 베이스 공유**

### 사이즈가 베이스와 거의 같음
`my-first-nginx 91.8MB` vs `nginx:alpine 91.8MB`
이유: 추가한 게 24.6KB뿐이라 표시 단위(MB)에서 차이 안 보임. 디스크에선 베이스 21개 레이어 공유로 거의 추가 안 먹음.

### 41바이트 HTML인데 왜 24.6KB 레이어?
- 파일시스템 메타데이터 (권한, 타임스탬프)
- 디렉토리 엔트리
- BuildKit attestation 정보
→ 1바이트 파일도 보통 수십 KB 레이어가 됨

## 이미지 ≠ 컨테이너 (배포 흐름의 핵심)

> **이미지를 다시 빌드해도 이미 떠있는 컨테이너는 안 바뀜**.

- 이미지 = 스냅샷 (변경 가능)
- 컨테이너 = 그 스냅샷으로 만든 인스턴스 (한 번 만들면 그 시점 이미지로 고정)

### 새 이미지 반영 = 컨테이너 교체
```bash
docker rm -f my-app
docker run -d -p 8080:80 --name my-app my-first-nginx
```

회사의 "배포"가 실제로는 이 동작:
1. 새 이미지 빌드
2. ECR/registry에 push
3. ECS/k8s가 옛 컨테이너 죽이고 새 이미지로 새 컨테이너 띄움

ECS/k8s가 이걸 자동화/무중단으로 해주는 도구일 뿐, **본질은 같음**.

## arm64 vs amd64 (또 등장)

`docker history`에서 `alpine-minirootfs-3.23.4-aarch64.tar.gz` 보임.
- Apple Silicon Mac에서 빌드 → arm64(aarch64) 이미지
- EC2 amd64에 그대로 올리면 안 돌 수 있음
- 해결: `docker buildx`로 멀티 아키텍처 빌드 (Phase 2-3에서 다룸)

## 핵심 한 줄

> Dockerfile은 이미지를 만드는 레시피이고, 한 줄당 한 레이어가 만들어지며, 안 바뀐 레이어는 캐시에서 재사용된다. 이미지를 새로 빌드해도 기존 컨테이너는 안 바뀐다 — "배포"는 컨테이너 교체.

## Q&A 메모

**Q: CMD/EXPOSE 안 적어도 nginx가 동작한 이유?**
A: 베이스 이미지(`nginx:alpine`)가 이미 `CMD ["nginx" "-g" "daemon off;"]`, `EXPOSE 80`을 갖고 있음. Dockerfile은 베이스의 모든 설정을 상속받음.

**Q: 같은 이름으로 다시 빌드하면 옛 이미지는 어디 가나?**
A: 옛 이미지는 사라지지 않고 `<none>:<none>` 태그(이름 없는 dangling 이미지)로 남음. `docker images -f dangling=true`로 확인 가능, `docker image prune`으로 정리.
