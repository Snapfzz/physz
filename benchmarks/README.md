# Đánh giá PhysZ

Chạy bun run eval và bun run benchmark tại root. Hai script tham chiếu dùng Node. [Mẫu ban đầu](results/js-reference-v1.json) chỉ đo phép truyền nhiệt giữa các cặp độc lập trong Float64Array. Không có runtime PhysZ, render, cấp phát world, WASM hoặc truyền dữ liệu qua biên.

Mỗi kích thước dùng 10 lượt làm nóng, 100 lượt đo, mỗi lượt 300 tick ở bước mô phỏng 1/60 giây. Reset ngoài khoảng đo. JSON ghi p50 và p95 của thời gian trung bình mỗi tick trong từng lượt. Không diễn giải thành p95 từng tick. latest.json là kết quả cục bộ. Chỉ chép sang results/ sau review, giữ mốc cũ. So cùng máy, runtime, cấu hình build và workload.

## Điều kiện cho mỗi thay đổi

- Hiện tại chạy eval trước benchmark. Bất kỳ ca sai hoặc kết quả benchmark sai đều chặn. Ca nhiệt kiểm tra sai số 0,01 K, năng lượng tương đối 10⁻⁵, thứ tự nóng lạnh, tách liên kết ở đầu tick 120, nhiệt dung khác nhau và cấu hình lỗi.
- Mốc 0 đưa cùng dữ liệu sang Rust và WASM. Khi có runtime, đo từng tick toàn đường xử lý, gồm lệnh và đọc trạng thái. Tách thời gian tải, JS/WASM, solver và render. Mục tiêu trong budgets.json là 2 ms p95 cho 100 cặp trên máy chuẩn. Timing máy khác chỉ để tham khảo. Chưa áp ngưỡng này cho JS tham chiếu.
- Mốc 1 thêm eval vòng đời, world độc lập, lệnh cùng tick, replay và sai số tích lũy. Mỗi mô hình mới cần nghiệm hoặc dữ liệu đối chiếu, miền hợp lệ, ca biên và workload trước khi merge.
- Mốc 2 đo bundle JS + WASM gzip từ consumer sạch. Chốt trần byte từ bản đầu đã duyệt. Chặn tăng trên 15% so với bản cùng cấu hình. Kiểm tra kiểu API, module không dùng, init/dispose lặp, RAM và tương thích preset.
- Mốc 3–4 kiểm 30/60/120 FPS và replay cùng input trong Basic Science và Orbit. Chụp hình khi cần kiểm UI. Chỉ so pixel cùng nền tảng và trình duyệt. Không dùng hình ảnh thay cho số đo vật lý.
- Mốc 5 tự động chạy trong gumpbox-dev. Lưu commit, nhãn máy công khai, target, phiên bản, cấu hình, số mẫu và lỗi tái hiện được. Nếu thiếu mốc, yêu cầu duyệt thủ công. Không tự ghi đè baseline khi test lỗi. Không đưa tên máy cá nhân, trace riêng hoặc secret vào artifact công khai.
