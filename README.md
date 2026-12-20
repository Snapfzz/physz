# Snapfzz PhysZ

Declare the laws. Simulate the world.

Framework vật lý nhúng trực tiếp vào game. Game khai báo mô hình, tham số và nguồn dữ liệu. PhysZ điều phối các hệ vật lý theo từng bước thời gian, kiểm tra kết quả và phát sự kiện.

API đầu tiên dùng TypeScript cho Three.js. Lõi Rust chạy qua WebAssembly trên web. Các engine native sau này dùng chung lõi qua C ABI.

[Kế hoạch, ví dụ API và tiêu chí nghiệm thu](PLAN.md)

Đang ở giai đoạn thiết kế. Tên dự kiến là `snapfzz/physz` trên GitHub và `@snapfzz/physz` trên npm.

Snapfzz dự kiến phát hành framework mã nguồn mở. Mô phỏng và kiểm tra cục bộ không cần tài khoản. Goozz là dự án sử dụng độc lập.

[Bộ đo và tiêu chí đánh giá](benchmarks/README.md) · Chạy bằng Node 20+ trong môi trường phát triển. Hai lệnh hiện kiểm tra công cụ bằng mô hình nhiệt tham chiếu JavaScript.

```sh
node --test evals/thermal.test.mjs
node benchmarks/run.mjs
```
