FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.26-alpine AS api
WORKDIR /app
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/cmd ./cmd
COPY backend/internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -o /server ./cmd/server

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=api /server /server
COPY --from=web /web/dist /web
COPY shared/fixtures/sample-project.json /shared/fixtures/sample-project.json
ENV STATIC_DIR=/web DATA_DIR=/tmp/data SAMPLE_FIXTURE_PATH=/shared/fixtures/sample-project.json
ENTRYPOINT ["/server"]
