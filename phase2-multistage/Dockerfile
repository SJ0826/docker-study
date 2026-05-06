# ===== Stage 1: Builder =====
# 빌드 도구 다 들어있는 무거운 이미지로 빌드만 수행
FROM node:20 AS builder

WORKDIR /app

# devDependencies(typescript, @types) 포함 전부 설치 — 빌드에 필요하니까
COPY package.json ./
RUN npm install

# 소스 복사 후 TypeScript 컴파일 → /app/dist/*.js 생성
COPY . .
RUN npm run build


# ===== Stage 2: Runner =====
# 실행만 하면 되는 가벼운 이미지로 새출발
FROM node:20-alpine

WORKDIR /app

# package.json만 다시 복사하고, production 의존성만 설치
# (typescript, @types 같은 devDependencies는 안 깔림)
COPY package.json ./
RUN npm install --omit=dev

# builder 스테이지에서 빌드 결과물(dist/)만 복사해 옴
# src/*.ts, tsc, @types 등 빌드 부산물은 전부 버려짐
COPY --from=builder /app/dist ./dist

EXPOSE 3000
CMD ["node", "dist/server.js"]
