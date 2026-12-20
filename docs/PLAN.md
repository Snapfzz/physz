# Snapfzz PhysZ · Kế hoạch triển khai 20/12/2026

## Snapfzz và phạm vi mã nguồn mở

Snapfzz duy trì PhysZ như framework OSS. Goozz UI là consumer tùy chọn. Giữ core, API, adapter chung, preset ví dụ, benchmark và eval chạy offline trong repo công khai dự kiến. Đề xuất Apache-2.0 cho mã mới, chờ chủ sở hữu chốt trước khi phát hành. Không đưa code game riêng vào fixture.

Dịch vụ Snapfzz phát triển riêng, phụ thuộc một chiều vào bản phát hành PhysZ. Thử nghiệm đầu tiên sau v0.1 là chạy hàng loạt scenario headless, gửi phiên bản core, seed và preset, trả kết quả cùng báo cáo sai số. Cùng input phải đáp ứng cùng dung sai ở local và dịch vụ. Auth, quota, billing, storage và điều phối worker nằm ngoài framework. Chỉ xem xét multiplayer sau khi đo replay và độ trễ. Không bắt buộc kết nối dịch vụ khi chạy game.

## Benchmark và eval từ ngày đầu

[Quy trình, ngân sách và điều kiện duyệt](../benchmarks/README.md). Mốc chuẩn bị đã có harness JS tham chiếu. Mỗi mốc bên dưới phải bổ sung eval và benchmark tương ứng trước khi chuyển mốc. Mốc 0 ưu tiên tái sử dụng ca chuẩn trên native và WASM. Không trì hoãn việc đo tới cuối dự án. Sau v0.1, mỗi adapter native phải qua cùng bộ ca và có baseline riêng. Ước lượng cũ 13–21 ngày chỉ bao gồm bản thử web, chưa tính tự động hóa CI, dịch vụ hoặc công bố OSS.


## Mục tiêu runtime
Từ một cấu hình có đơn vị rõ ràng, tái tạo cùng quy luật trong nhiều game. Vòng đời giống một framework ứng dụng. Module khai báo dữ liệu cần đọc, đại lượng đóng góp và sự kiện đầu ra. Server mặc định nằm trong tiến trình game. Không cần HTTP, cơ sở dữ liệu, tài khoản hay máy chủ mạng.

Tên PhysZ đã xuất hiện ở [Fusion Engine Labs](https://github.com/Fusion-Engine-Labs/physZ), [một repo khác](https://github.com/egorusakov373-design/PhysZ) và [ZXEngine](https://github.com/AshenvaleZX/ZXEngine). Dùng đầy đủ Snapfzz PhysZ. Tại ngày khảo sát không tìm thấy snapfzz/physz qua git ls-remote, npm công khai trả 404 cho @snapfzz/physz. Chưa giữ tên hay xác minh nhãn hiệu.

## Triết lý framework

Game khai báo **quy luật nào áp dụng**. PhysZ chịu trách nhiệm **khi nào và theo thứ tự nào các hệ chạy**. Game chỉ cấp thời gian, input và dữ liệu engine. Một world là một physics server trong tiến trình, có thể chạy không renderer. Không yêu cầu mạng, starter, trình tạo dự án hay CLI.

- **Đảo ngược quyền điều khiển.** Framework gọi các hệ theo vòng đời đã định. Không để từng game tự ghép thứ tự tính lực, trao đổi nhiệt và kiểm tra kết quả.
- **Module và cấp phát phụ thuộc.** Module công bố dữ liệu đầu vào, dịch vụ cung cấp và tham số. Khi tạo world, framework nối từng nhu cầu với đúng một nguồn, chẳng hạn module nhiệt nhận contact từ liên kết khai báo hoặc adapter Cannon. Dùng kiểu dữ liệu và hàm khởi tạo tường minh. Không cần reflection, decorator hay container DI tổng quát.
- **Kết hợp có kiểm soát.** Hệ đọc cùng trạng thái đầu bước, trả đóng góp. Chỉ một nơi ghi trạng thái cuối. Phân biệt dữ liệu đọc từ tick trước với phụ thuộc cùng tick. Báo lỗi thiếu nguồn, trùng quyền ghi hoặc chu trình cùng tick trước khi chạy.
- **Độc lập nền tảng.** Công thức không biết mesh, camera hay engine. Mỗi module có đơn vị, miền hợp lệ, ca kiểm tra, dung sai và chi phí tính toán riêng. Thêm module thứ hai mà không sửa vòng lặp của game là tiêu chí thiết kế.

## Ngôn ngữ và API

| Bề mặt | Ngôn ngữ | Trách nhiệm |
|---|---|---|
| API chính v0.1 | TypeScript, phát hành ESM JavaScript và .d.ts | Khai báo world, nhận lệnh, đọc kết quả trong game Three.js hoặc web thuần |
| Lõi và module vật lý dùng chung | Rust | Công thức, lịch tick, trạng thái, kiểm tra dữ liệu và quy tắc bảo toàn |
| Cầu nối web | Rust qua wasm-bindgen, WebAssembly | Khởi tạo bất đồng bộ một lần, trao đổi dữ liệu theo lô |
| Native sau v0.1 | Rust xuất C ABI | Unity gọi từ C#, Godot dùng GDScript qua GDExtension C++, Unreal dùng C++ và Blueprint |

Chọn object TypeScript có kiểu để cấu hình. Dùng cùng schema cho preset và fixture, không tạo ngôn ngữ mới. Logic vật lý muốn chia sẻ giữa các đích viết bằng Rust. Adapter xử lý input, contact và hiển thị riêng của game. Tên phương thức là đề xuất để duyệt trước khi viết SDK.

```ts
import { PhysZ, thermal } from '@snapfzz/physz'

const world = await PhysZ.create({
  hz: 60,
  modules: [thermal({
    bodies: [
      { id: 'a', temperatureK: 350, heatCapacityJPerK: 100 },
      { id: 'b', temperatureK: 250, heatCapacityJPerK: 100 }
    ],
    links: [{ id: 'ab', from: 'a', to: 'b', conductanceWPerK: 10 }]
  })]
})

world.enqueue({ tick: 120, type: 'thermal.setConductance',
                link: 'ab', conductanceWPerK: 5 })

// Gọi từ vòng lặp sẵn có của game, dtSeconds tính bằng giây.
function update(dtSeconds: number) {
  world.advance(dtSeconds)
  return world.readState()
}

function dispose() {
  world.dispose()
}
```

Ví dụ có thay đổi G nên dùng ca nghiệm từng đoạn để đối chiếu. Ca chuẩn G cố định bên dưới bỏ lệnh enqueue. Bản đầu chỉ chấp nhận các cặp nhiệt độc lập. Từ chối hai liên kết cùng chia sẻ một vật cho đến khi có solver mạng.

## Vòng đời và hợp đồng của world

1. **Create.** Kiểm tra cấu hình ở biên Rust, nối phụ thuộc, chuẩn bị buffer và khởi tạo theo thứ tự phụ thuộc. Nếu lỗi, giải phóng phần đã tạo và trả mã lỗi kèm đường dẫn tham số.
2. **Advance.** Game có delta biến thiên dùng advance(seconds). Host có fixed tick gọi step() một lần mỗi bước đã khớp tần số. Cấm trộn hai chế độ trên một world. Không mở vòng render riêng.
3. **Tick.** Bắt đầu từ tick 1. Áp lệnh trước tính toán theo thứ tự đăng ký, từ chối tick đã qua. Đọc snapshot, tính đóng góp, chạy solver thuộc quyền PhysZ nếu có, kiểm tra trước khi ghi kết quả. Khi xuất hiện NaN, dừng world ở trạng thái hợp lệ gần nhất và báo module, tick, body. Không tua lại solver ngoài.
4. **Publish.** readState() chỉ đọc trạng thái đã hoàn thành. Phát sự kiện sau khi ghi, callback chỉ được đặt lệnh cho tick sau. Tránh callback xuyên WASM theo từng vật. Tách cảnh báo sai số khỏi lỗi input.
5. **Dispose.** Giải phóng theo thứ tự ngược, bỏ listener và lệnh chờ. Cho phép dispose lặp. Từ chối step sau khi hủy.

## Kiến trúc

- Hai crate Rust core và thermal, mô hình thuần và fixture độc lập renderer. Thêm glam cho toán vector, Serde khi cần preset, wasm-bindgen ở biên web. API TypeScript theo hợp đồng ở trên.
- Backend cơ học tùy chọn. Rapier cho cảnh web mới cần rigid body, Cannon cho Orbit. Khi host điều khiển solver, PhysZ chỉ đưa đóng góp trước bước và nhận contact sau bước cho tick tiếp theo. Khi PhysZ điều khiển thì gọi solver một lần mỗi tick. Không áp gravity hai lần.
- Chuẩn nội bộ SI, Y lên, thuận tay phải. Adapter chuyển orientation, chiều dài và vận tốc theo cơ sở. upAxis Y hoặc Z là cài đặt lúc tạo world. Vector gravity độc lập để hỗ trợ môi trường đặc biệt. Với Unreal mặc định (x,y,z) thành 100 × (−z,x,y) cho vị trí cm. Kiểm tra dấu quay riêng. Không nhân mọi tham số với scale mesh.
- Mỗi tick nhận lệnh theo tick và thứ tự, chụp trạng thái, tính đóng góp từ cùng snapshot, tổng hợp, chạy solver nếu sở hữu, cập nhật contact, phát sự kiện ổn định theo ID. Dùng fixed step thử 60 Hz, render nội suy. Host đã có accumulator thì dùng lại. Không serialize JSON mỗi frame. Mỗi world giải phóng được độc lập.
- Preset versioned gồm môi trường, vật liệu và body. Tham số nóng thay tại biên tick có kiểm tra miền. Thay solver hoặc hệ trục cần tái tạo world. Phân biệt hệ số dẫn nhiệt vật liệu W/(m·K) với độ dẫn của liên kết W/K. Từ chối giá trị không hữu hạn, khối lượng hoặc nhiệt dung không dương, độ dẫn âm, ID không tồn tại và cấu hình solver mâu thuẫn.

## Backlog theo thứ tự phụ thuộc

Ước lượng ngày công cho một người, chưa gồm thời gian chờ thiết bị. Mỗi mốc có thể dừng để đánh giá.

| Mốc | Công việc và đầu ra | Nghiệm thu | Ngày |
|---|---|---|---:|
| 0 | Chốt schema, quy ước đơn vị, eval, benchmark, fixture và phạm vi license. Lập Rust crate và smoke build WASM trong VM. | Một fixture chạy được native và trình duyệt, khóa dependency. | 1–2 |
| 1 | World, nối phụ thuộc, tick, command queue, thermal hai vật, trạng thái contact bật/tắt, reset và snapshot. | Qua ca chuẩn, từ chối phụ thuộc thiếu, trùng hoặc vòng. Hai world độc lập. | 3–4 |
| 2 | Web bindings, ESM, types, lifecycle và preset. | Kiểm tra kiểu và chạy ví dụ API từ gói sạch trong trang Three.js có sẵn. Thay G đúng tick, hủy và tạo lại world, không cần Rust ở game. | 3–5 |
| 3 | Gắn Basic Science bằng scene riêng. Test tĩnh, pause, điều hướng và cleanup. | Đồ thị nhiệt độ và sai số bằng UI hiện có, so nghiệm đúng với mô phỏng, không tăng tải bài khác. | 2–3 |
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

## Phát hành và trách nhiệm

Chỉnh source trên Mac. Cài, build, test, server và deploy trong checkout cô lập gumpbox-dev theo quy ước workspace, không mount, không đưa secrets. Trước phát hành kiểm kê Cargo/npm theo target, mã sinh, WASM, font và asset. Ưu tiên MIT, BSD và Apache-2.0, giữ bản quyền, license, NOTICE và dấu thay đổi áp dụng. Dừng phát hành nếu thiếu quyền. Chưa chốt license phát hành. Repo, package và demo chưa công bố.
