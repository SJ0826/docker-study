# 베이스: nginx:alpine
FROM nginx:alpine

# 호스트의 index.html을 이미지 안 /usr/share/nginx/html/index.html로 복사
# 즉 nginx의 기본 환영 페이지를 내가 만든 HTML로 덮어쓰는 것
COPY index.html /usr/share/nginx/html/index.html