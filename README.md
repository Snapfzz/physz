# Snapfzz PhysZ

Declare the laws. Simulate the world.

Framework vật lý nhúng vào game. Hiện có bước thời gian Rust, mô hình nhiệt hai vật, kiểu cấu hình TypeScript và bộ đối chiếu JavaScript. API world, WASM và Three.js đang được thiết kế.

- [Kiến trúc và roadmap](docs/PLAN.md)
- [Quản trị kỹ thuật](governances/README.md) · [Quy trình kiểm tra](governances/runbooks/RB-001-check.md)
- [Benchmark](benchmarks/README.md) · [Evals](evals/README.md)
- [Quy tắc agent](AGENTS.md)

Trong checkout phát triển dùng Rust edition 2024 với rustfmt và Clippy, Bun 1.4.5, Node 20+.

```sh
bun install --frozen-lockfile
bun run check
bun run benchmark
```

Dự kiến phát hành mã nguồn mở. Package đang private, chưa cấp giấy phép phân phối.
