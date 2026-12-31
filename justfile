default:
    @just --list
# 開発用に動かす（ポート 5212）
dev:
    npm run dev -- --port 5212
# 終わったと言う前に必ず通す
check:
    npm run typecheck && npm test
