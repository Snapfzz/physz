// Mounts the Goozz controls that ui.tsx drew. Each one follows the native
// element in front of it and hands every change back to it.
import { useEffect, useReducer } from "react";
import { createRoot } from "react-dom/client";
import { Choice, Flip, Range } from "./ui.tsx";

type Native = HTMLInputElement | HTMLSelectElement;

function Face({ native, by }: { native: Native; by: string }) {
	const [, follow] = useReducer((count: number) => count + 1, 0);
	useEffect(() => {
		const events = ["input", "change", "sync"];
		for (const name of events) native.addEventListener(name, follow);
		const seen = new MutationObserver(follow);
		seen.observe(native, { attributes: true, childList: true });
		return () => {
			for (const name of events) native.removeEventListener(name, follow);
			seen.disconnect();
		};
	}, [native]);
	const tell = (event: string) =>
		native.dispatchEvent(new Event(event, { bubbles: true }));
	const { disabled } = native;
	if (native instanceof HTMLSelectElement)
		return (
			<Choice
				{...{ by, disabled }}
				value={native.value}
				options={[...native.options].map((item) => [item.value, item.text])}
				set={(value) => {
					native.value = value;
					tell("input");
					tell("change");
				}}
			/>
		);
	if (native.type === "checkbox")
		return (
			<Flip
				{...{ by, disabled }}
				on={native.checked}
				set={() => native.click()}
			/>
		);
	return (
		<Range
			{...{ by, disabled }}
			value={native.valueAsNumber}
			min={Number(native.min)}
			max={Number(native.max)}
			step={Number(native.step)}
			set={(value, event) => {
				native.value = String(value);
				tell(event);
			}}
		/>
	);
}
for (const mount of document.querySelectorAll<HTMLElement>("[data-by]"))
	createRoot(mount).render(
		<Face
			native={mount.previousElementSibling as Native}
			by={mount.dataset.by!}
		/>,
	);
