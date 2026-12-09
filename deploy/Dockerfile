# 私有化部署镜像：构建期完成三端打包，运行期只跑一个启动器（接口 + 三端静态站点）
# 说明：本项目运行时零第三方依赖（Node 原生类型擦除直接跑 .ts），因此运行镜像不需要 node_modules
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    SUPEREDU_PORT=8787 \
    SUPEREDU_TEACHER_PORT=5181 \
    SUPEREDU_STUDENT_PORT=5182 \
    SUPEREDU_ADMIN_PORT=5183 \
    SUPEREDU_WORKSPACE=/data
# 只复制运行所需：接口源码、内核源码、共享包源码、三端构建产物、静态服务与启动器
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/services ./services
COPY --from=build /app/agent-runtime ./agent-runtime
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/teacher-web/dist ./apps/teacher-web/dist
COPY --from=build /app/apps/student-web/dist ./apps/student-web/dist
COPY --from=build /app/apps/admin-web/dist ./apps/admin-web/dist
COPY --from=build /app/tools/serve-dist.mjs ./tools/serve-dist.mjs
COPY --from=build /app/deploy ./deploy
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8787 5181 5182 5183
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "deploy/start.mjs"]