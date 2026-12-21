import { expect, test } from "bun:test";
import { Float32BufferAttribute, Uint16BufferAttribute } from "three";
import { splitCanopy } from "../packages/playground/birch.ts";

test("petioles use distinct vertices shared by bark and cut foliage", () => {
	const position = new Float32BufferAttribute(
		Array.from({ length: 8 }, (_, i) => [0, i, 0]).flat(),
		3,
	);
	const input = new Uint16BufferAttribute(
		[0, 1, 2, 2, 1, 3, 3, 1, 4, 5, 6, 7, 6, 7, 3],
		1,
	);
	const green = Uint8Array.of(0, 0, 1, 1, 1, 0, 0, 1);
	const result = splitCanopy(input, green, position);
	expect(result.bark).toEqual([0, 1, 2]);
	expect(result.anchors).toEqual([1, 2]);
	// A UV seam duplicates the position while keeping separate texture indices.
	position.setY(5, position.getY(2));
	const joined = splitCanopy(input, green, position);
	expect(joined.bark).toEqual([0, 1, 2, 5, 6, 7]);
	expect(joined.anchors).toEqual([1, 2, 6, 7]);
	expect(() => splitCanopy(input, green.fill(0), position)).toThrow(
		/No shared/,
	);
	expect(() => splitCanopy(input, green.fill(1), position)).toThrow(
		/No shared/,
	);
});
