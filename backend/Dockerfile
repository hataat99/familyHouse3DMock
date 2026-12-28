FROM golang:1.26-alpine AS build
WORKDIR /app
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/cmd ./cmd
COPY backend/internal ./internal
RUN CGO_ENABLED=0 go build -o /server ./cmd/server
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /server /server
COPY shared/fixtures/sample-project.json /shared/fixtures/sample-project.json
ENV DATA_DIR=/tmp/data
ENTRYPOINT ["/server"]
