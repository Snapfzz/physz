# Goozz PhysZ

Declare the laws. Simulate the world.

Framework vật lý nhúng trực tiếp vào game. Game khai báo mô hình, tham số và nguồn dữ liệu. PhysZ điều phối các hệ vật lý theo từng bước thời gian, kiểm tra kết quả và phát sự kiện.

API đầu tiên dùng TypeScript cho Three.js. Lõi Rust chạy qua WebAssembly trên web. Các engine native sau này dùng chung lõi qua C ABI.

[Kế hoạch, ví dụ API và tiêu chí nghiệm thu](PLAN.md)

Đang ở giai đoạn thiết kế. Tên dự kiến là `goozz-ui/physZ` trên GitHub và `@goozz-ui/physz` trên npm.
