# Phase 2-3: 멀티스테이지 빌드

## 왜 필요한가 — 문제부터

Single-stage Dockerfile은 빌드에 필요한 도구와 실행에 필요한 것을 **한 이미지에 다 박는다**.

| 구성 요소 | 빌드에 필요? | 실행에 필요? |
|---|---|---|
| Node 런타임 | ✅ | ✅ |
| 앱 소스 | ✅ | ❌ (컴파일된 JS만 있으면 됨) |
| TypeScript 컴파일러 (`tsc`) | ✅ | ❌ |
| `@types/*` (devDependencies) | ✅ | ❌ |
| npm 캐시·빌드 부산물 | ✅ | ❌ |

→ 실행에 불필요한 것까지 다 들고 다님.

**문제점:**
- 이미지 비대 → ECR push/pull 느림 → 배포 느려짐 (회사 빌드 10분 문제와 직결)
- 공격 표면 넓음 (런타임에 컴파일러·빌드 도구 살아있음)

## 핵심 아이디어

> **"빌드용 이미지"와 "실행용 이미지"를 분리하고, 결과물만 복사한다.**

```dockerfile
# Stage 1: Builder (무거워도 됨)
FROM node:20 AS builder
WORKDIR /app
COPY package.json ./
RUN npm install              # devDependencies까지 전부
COPY . .
RUN npm run build            # → /app/dist/*.js 생성

# Stage 2: Runner (가벼워야 함)
FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev   # production 의존성만
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["node", "dist/server.js"]
```

### 핵심 문법
- `FROM <image> AS <name>` — 스테이지에 이름 붙임
- `COPY --from=<name>` — 다른 스테이지에서 파일 가져옴
- 두 번째 `FROM`이 등장하는 순간 **이전 스테이지는 통째로 버려짐**, 새 이미지로 시작
- 최종 이미지 = 마지막 `FROM`부터의 산출물만

## 실측 결과 (TypeScript Express 앱)

| 빌드 방식 | 베이스 | 크기 |
|---|---|---|
| Single-stage | `node:20` (Debian) | **1.66 GB** |
| Multi-stage | `node:20-alpine` runner | **241 MB** |

→ **약 7배 감소.** (1.42GB 절감)

### 줄어든 이유 분해
- 베이스 변경: Debian (~1.1GB) → Alpine (~150MB)
- `tsc`, `@types/*` (devDependencies) 제거
- `src/*.ts` 소스 제거 (`dist/*.js`만 가져옴)
- npm 캐시·빌드 부산물 제거

## BuildKit 병렬 빌드 (보너스)

빌드 로그에서:
```
=> [builder 6/6] RUN npm run build           0.6s
=> [stage-1 4/5] RUN npm install --omit=dev  2.7s
```
이 두 줄이 **동시에** 실행됨. BuildKit은 의존성 없는 스테이지를 **병렬 실행**.

회사 4-stage Dockerfile(`base/deps/builder/runner`)도 이 병렬성을 노린 구조.

## 캐싱 전략 (Phase 2-2와 연결)

```dockerfile
COPY package.json ./       # 거의 안 바뀜 → 캐시 잘 됨
RUN npm install            # 무거운 작업, 캐시 살리는 게 중요
COPY . .                   # 자주 바뀜 → 여기 아래만 매번 다시
RUN npm run build          # 빠른 작업이라 매번 돌아도 OK
```

> **자주 바뀌는 것일수록 아래로. 거의 안 바뀌는 것은 위로.**

캐시 무효화는 **변경된 줄부터 아래 전부**에 전파됨.

## 핵심 원칙

> **다른 스테이지에서 가져오는 건 "버릴 수 없는 산출물"만.
> 의존성은 runner에서 production-only로 새로 설치한다.**

builder의 `node_modules`를 통째로 `COPY --from`하면 devDependencies까지 따라와서 multi-stage 효과가 반감됨.

## 핵심 한 줄

> 빌드 단계와 실행 단계를 분리해서, 실행 이미지에는 산출물만 가져오고 의존성은 production-only로 새로 깐다. 이미지가 작아지고 보안 표면도 줄어든다.

---

## Q&A 메모

**Q: builder의 `node_modules`를 그냥 통째로 `COPY --from=builder`하면 안 되나?**
A: 안 됨. builder는 `npm install`(전체)을 해서 typescript, @types/* 같은 devDependencies가 박혀있음. 그걸 가져오면 multi-stage 다이어트 효과의 큰 부분이 날아감. runner는 자기 스테이지에서 `package.json`만 받아 `--omit=dev`로 깨끗하게 새로 설치해야 함.

**Q: builder에서 dist 복사해올 거면 runner에서 `npm install`은 왜 또 함?**
A: `tsc`는 **번들러가 아님**. `src/server.ts` → `dist/server.js`로 단순 변환만 함. `dist/server.js` 안에는 `require("express")`가 그대로 살아있고, 실행 시 `/app/node_modules/express`를 찾음. 그래서 runner에 `node_modules`가 물리적으로 있어야 동작함.
- **비유:** `dist/server.js`는 레시피 카드, `node_modules`는 냉장고 속 재료. 둘 다 있어야 요리(=실행)가 됨.
- 번들러(webpack/esbuild/Next.js standalone)를 쓰면 의존성 코드까지 한 파일로 합쳐서 `node_modules` 거의 불필요해짐 → 회사 Dockerfile의 `standalone` 키워드가 이거.

**Q: builder의 `RUN npm install`을 `COPY . . `보다 먼저 하는 이유는?**
A: 캐시 효율. `package.json`은 거의 안 바뀌고 소스(`src/*.ts`)는 자주 바뀜. 순서를 반대로 하면 소스 한 줄 고칠 때마다 무거운 `npm install`이 매번 다시 돔.

**Q: single-stage 1.66GB는 도대체 뭐가 그렇게 컸던 건가?**
A: `node:20`(Debian) 베이스만 ~1.1GB. 거기에 npm install로 깔린 typescript/@types(수백MB), npm 캐시까지 다 포함. Alpine으로 바꾸고 dev 의존성 빼면 그 대부분이 날아감.

---

## 회사 Dockerfile과의 연결

회사 Next.js Dockerfile은 4-stage 구조: `base / deps / builder / runner`
- `base`: 공통 베이스 (Node 버전, 시스템 패키지)
- `deps`: 의존성 설치만 — 캐싱 효율 극대화
- `builder`: Next.js 빌드
- `runner`: 최종 실행 — 가장 가벼움

오늘 익힌 2-stage가 그 토대. Phase 2-4 끝나면 회사 Dockerfile 전체 분석 가능해질 것.
