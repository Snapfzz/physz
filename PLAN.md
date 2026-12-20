# Goozz PhysZ · Kế hoạch triển khai 20/12/2026

## Mục tiêu

Từ một cấu hình có đơn vị rõ ràng, tái tạo cùng quy luật trong nhiều game. Vòng đời giống một framework ứng dụng. Module khai báo dữ liệu cần đọc, đại lượng đóng góp và sự kiện đầu ra. Server mặc định nằm trong tiến trình game. Không cần HTTP, cơ sở dữ liệu, tài khoản hay máy chủ mạng.

Tên PhysZ đã xuất hiện ở [Fusion Engine Labs](https://github.com/Fusion-Engine-Labs/physZ), [một repo khác](https://github.com/egorusakov373-design/PhysZ) và [ZXEngine](https://github.com/AshenvaleZX/ZXEngine). Dùng đầy đủ Goozz PhysZ. Tại ngày khảo sát không tìm thấy goozz-ui/physZ qua git ls-remote, npm công khai trả 404 cho physz và @goozz-ui/physz. Chưa giữ tên hay xác minh nhãn hiệu.

## Trải nghiệm đầu tiên

Starter Three.js dùng Vite, TypeScript và runtime WASM dựng sẵn. Mục tiêu sau khi có bản phát hành là sao chép examples/three, cài theo lockfile và chạy script dev. Không cần Rust để dùng starter. Có hai khối nóng/lạnh tiếp xúc, màu theo nhiệt độ, điều khiển tách/ghép, pause/reset, tua từng tick, đồ thị nhiệt độ và sai lệch năng lượng. Đổi hệ số dẫn hiệu dụng ngay khi chạy. Dùng Knob, Gauge và biểu đồ Goozz UI ở demo khi tiết kiệm công, không đưa React vào runtime. Không tạo CLI v0.1. Dự án có sẵn chỉ cài gói và chọn backend.

## Kiến trúc

- Một crate Rust đầu tiên, mô hình thuần và fixture độc lập renderer. Thêm glam cho toán vector, Serde khi cần preset, wasm-bindgen ở biên web. TypeScript facade xuất createWorld, enqueue, step, readState, dispose. Bản đầu không cần DI container hay hệ plugin tải động.
- Backend cơ học tùy chọn. Rapier cho cảnh web mới cần rigid body, Cannon cho Orbit. Khi host điều khiển solver, PhysZ chỉ đưa đóng góp trước bước và nhận contact sau bước cho tick tiếp theo. Khi PhysZ điều khiển thì gọi solver một lần mỗi tick. Không áp gravity hai lần.
- Chuẩn nội bộ SI, Y lên, thuận tay phải. Adapter chuyển orientation, chiều dài và vận tốc theo cơ sở. upAxis Y hoặc Z là cài đặt lúc tạo world. Vector gravity độc lập để hỗ trợ môi trường đặc biệt. Với Unreal mặc định (x,y,z) thành 100 × (−z,x,y) cho vị trí cm. Kiểm tra dấu quay riêng. Không nhân mọi tham số với scale mesh.
- Mỗi tick nhận lệnh theo tick và thứ tự, chụp trạng thái, tính đóng góp từ cùng snapshot, tổng hợp, chạy solver nếu sở hữu, cập nhật contact, phát sự kiện ổn định theo ID. Dùng fixed step thử 60 Hz, render nội suy. Host đã có accumulator thì dùng lại. Không serialize JSON mỗi frame. Mỗi world giải phóng được độc lập.
- Preset versioned gồm môi trường, vật liệu và body. Tham số nóng thay tại biên tick có kiểm tra miền. Thay solver hoặc hệ trục cần tái tạo world. Phân biệt hệ số dẫn nhiệt vật liệu W/(m·K) với độ dẫn của liên kết W/K. Từ chối giá trị không hữu hạn, khối lượng hoặc nhiệt dung không dương, độ dẫn âm, ID không tồn tại và cấu hình solver mâu thuẫn.

## Backlog theo thứ tự phụ thuộc

Ước lượng ngày công cho một người, chưa gồm thời gian chờ thiết bị. Mỗi mốc có thể dừng để đánh giá.

| Mốc | Công việc và đầu ra | Nghiệm thu | Ngày |
|---|---|---|---:|
| 0 | Chốt schema, quy ước đơn vị, fixture và phạm vi license. Lập Rust crate và smoke build WASM trong VM. | Một fixture chạy được native và trình duyệt, khóa dependency. | 1–2 |
| 1 | World, tick, command queue, thermal hai vật, trạng thái contact bật/tắt, reset và snapshot. | Qua ca chuẩn bên dưới, không phụ thuộc mesh. | 3–4 |
| 2 | Web bindings, ESM, types, lifecycle, examples/three và preset. | Starter chạy từ bản đóng gói sạch, thay tham số và reset, không cần toolchain Rust ở consumer. | 3–5 |
| 3 | Gắn Basic Science bằng scene riêng. Test tĩnh, pause, điều hướng và cleanup. | Đồ thị so nghiệm đúng và mô phỏng, không tăng tải bài khác. | 2–3 |
| 4 | Thử tái sử dụng trên Orbit với cannon-es, một cặp thùng có trao đổi nhiệt. | Không thay đổi chuyển động, test cargo cũ vẫn qua, dừng truyền nhiệt khi tách. | 2–4 |
| 5 | Kiểm performance, license, tài liệu nhúng và package thử nội bộ. | Đạt điều kiện phát hành bên dưới, có báo cáo giới hạn và cách quay lại bản trước. | 2–3 |

Tổng 13–21 ngày công cho bản thử web. Nếu mốc 0 chưa chạy WASM, giải quyết toolchain trước khi phát triển thêm module. Nếu mốc 4 cần sửa lõi để biết camera hay mesh, sửa lại ranh giới adapter.

## Ca chuẩn và kiểm tra

Hai vật cô lập có nhiệt dung C₁=C₂=100 J/K, nhiệt độ 350 K và 250 K, độ dẫn G=10 W/K. Nhiệt độ cân bằng 300 K. Khi tiếp xúc liên tục, chênh lệch sau t giây là 100 exp(−0,2t) K. Sau 5 s kỳ vọng khoảng 318,394 K và 281,606 K. Dùng nghiệm cặp chính xác cho mô hình hai vật, phân bổ năng lượng bằng nhau trái dấu. Khi G=0 hoặc ngắt liên kết, nhiệt độ đứng yên. Chưa suy rộng nghiệm hai vật sang mạng nhiều liên kết.

- Sai số thử ban đầu ≤0,01 K sau 5 s và sai lệch tổng năng lượng tương đối ≤10⁻⁵ tính theo tổng CᵢTᵢ ban đầu dương. Test thêm C khác nhau, trạng thái cân bằng và đổi G tại tick 120. Không đảo nóng lạnh.
- Phát cùng lệnh ở cùng tick khi render 30/60/120 FPS. So tại tick 300. Thử tháo scene khi đang tải, dispose lặp, không có RAF kép, không cấp phát buffer theo từng body mỗi tick.
- Basic Science dùng scene-runner.js gọi mount đồng bộ sau import. Đợi WASM trước mount, xử lý update(0, STATIC_T). Orbit dùng cargo.js có vòng step sẵn, nhận tiếp xúc sau world.step. Không sửa Space Inhabitats trước khi kiểm chứng Orbit.
- Đo p50/p95 tại 20, 100, 500 cặp độc lập, so với scene tắt PhysZ sau warm-up. Mục tiêu thử p95 phần PhysZ dưới 2 ms cho 100 cặp trên máy thử desktop đã ghi cấu hình. Báo riêng mobile, thời gian tải, kích thước gzip và bộ nhớ. Không tuyên bố 60 FPS toàn game dựa vào riêng số này.

## Sau bản thử

1. Thêm bộ lực trường và lực nổi, backend Rapier cho game mới. Tái dùng preset qua hai solver. Sau đó mới xét liên kết gãy, chất lưu, quang và điện từ theo game cần.
2. C ABI versioned dùng handle, buffer theo lô và mã lỗi. Chọn một native adapter theo project thực. Unity UPM + C#, Godot GDExtension, Unreal Runtime plugin. Mỗi adapter phải chạy fixture chuẩn, kiểm tra quy đổi trục và build được player ngoài editor.
3. CLI chỉ khi nhiều dự án lặp thao tác. Lệnh ứng viên đầu là physz validate scene.json để chạy ca kiểm tra headless trong CI. Dùng script repo trước. Chỉ thêm create-physz nếu nhiều starter có lựa chọn thực sự khác nhau. Không tạo lệnh bọc npm, Cargo hoặc công cụ export engine.

## Phát hành và trách nhiệm

Chỉnh source trên Mac. Cài, build, test, server và deploy trong checkout cô lập gumpbox-dev theo quy ước workspace, không mount, không đưa secrets. Trước phát hành kiểm kê Cargo/npm theo target, mã sinh, WASM, font và asset. Ưu tiên MIT, BSD và Apache-2.0, giữ bản quyền, license, NOTICE và dấu thay đổi áp dụng. Dừng phát hành nếu thiếu quyền. Chưa chọn license cho mã riêng. Repo, package và demo chưa công bố.
