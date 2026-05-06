FROM node:20-alpine
WORKDIR /app

#  package.json, package-lock.json만 먼저 복사
COPY package*.json ./
#  의존성 설치 (느린 단계) - copy를 먼저했으면 소스 한줄만 바뀌어도 매번 npm install
RUN npm install

# 나머지 소스 코드 복사
COPY . .

EXPOSE 3000
CMD ["node", "server.js"]
