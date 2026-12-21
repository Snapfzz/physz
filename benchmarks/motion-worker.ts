import { receiveMotion, sendMotion } from "../dist/sdk/bindings.js";

const port = self as unknown as {
	postMessage(data: ArrayBuffer, transfer: ArrayBuffer[]): void;
	onmessage: (event: MessageEvent<ArrayBuffer>) => void;
};
port.onmessage = ({ data }) => {
	const state = receiveMotion(data, 1);
	if (data.byteLength) throw Error("Incoming packet still live");
	for (let i = 0; i < 16; i++) {
		state.stage(undefined, 60);
		state.pairs(undefined);
		if (!state.commit()) throw Error("Worker commit failed");
		const packet = state.checkpoint(i + 2).buffer as ArrayBuffer;
		port.postMessage(packet, [packet]);
	}
	sendMotion(state, 17, port);
};
