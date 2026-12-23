// Goozz controls and the native elements behind them. The native element holds
// the value, so page scripts and checks read and write it as before. build.tsx
// renders these for the first paint, controls.tsx mounts them in the browser.
import { Badge } from "@goozz-ui/ui/badge";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@goozz-ui/ui/select";
import { Slider } from "@goozz-ui/ui/slider";
import { Switch } from "@goozz-ui/ui/switch";
import type { ReactNode } from "react";

export type Option = [value: string, text?: string];

/** Slider in place of a range input. `by` names the elements that label it. */
export function Range(props: {
	by: string;
	value: number;
	min: number;
	max: number;
	step: number;
	disabled?: boolean;
	set?: (value: number, event: "input" | "change") => void;
}) {
	const { by, value, set, ...rest } = props;
	return (
		<Slider
			{...rest}
			aria-labelledby={by}
			value={[value]}
			onValueChange={([next]) => set?.(next, "input")}
			onValueCommit={([next]) => set?.(next, "change")}
		/>
	);
}
export function Choice(props: {
	by: string;
	value: string;
	options: Option[];
	disabled?: boolean;
	set?: (value: string) => void;
}) {
	const { by, value, options, disabled, set } = props;
	const chosen = options.find(([key]) => key === value);
	return (
		<Select value={value} disabled={disabled} onValueChange={set}>
			<SelectTrigger aria-labelledby={by}>
				<SelectValue>{chosen?.[1] ?? value}</SelectValue>
			</SelectTrigger>
			<SelectContent>
				{options.map(([key, text]) => (
					<SelectItem key={key} value={key}>
						{text ?? key}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
export function Flip(props: {
	by: string;
	on: boolean;
	disabled?: boolean;
	set?: () => void;
}) {
	return (
		<Switch
			aria-labelledby={props.by}
			checked={props.on}
			disabled={props.disabled}
			onCheckedChange={props.set}
		/>
	);
}

export const behind = {
	className: "native",
	tabIndex: -1,
	"aria-hidden": true,
};

/** A named slider with its reading. `out` is the reading's id. */
export function Dial(props: {
	id: string;
	name: string;
	out?: string;
	first?: string;
	unit?: string;
	note?: string;
	min: number;
	max: number;
	step?: number;
	value?: number;
	row?: string;
}) {
	const { id, name, out, first, unit, note, min, max, step = 1, row } = props;
	const value = props.value ?? min;
	const by = `${id}-name ${id}-read`;
	return (
		<div className="dial" id={row}>
			<span id={`${id}-name`}>{name}</span>
			<span id={`${id}-read`} className="value">
				{out && (
					<output id={out} aria-live="off">
						{first}
					</output>
				)}
				{unit && ` ${unit}`}
				{note}
			</span>
			<input
				{...behind}
				id={id}
				type="range"
				{...{ min, max, step }}
				defaultValue={value}
			/>
			<div data-by={by}>
				<Range {...{ by, value, min, max, step }} />
			</div>
		</div>
	);
}
/** A named list of choices. Without `shown` only screen readers get the name. */
export function Pick(props: {
	id: string;
	name: string;
	options: Option[];
	value?: string;
	shown?: boolean;
	row?: string;
	hidden?: boolean;
}) {
	const { id, name, options, shown = true, row, hidden } = props;
	const value = props.value ?? options[0][0];
	const by = `${id}-name`;
	return (
		<div className="pick" id={row} hidden={hidden}>
			<span id={by} className={shown ? undefined : "gz-sr-only"}>
				{name}
			</span>
			<select {...behind} id={id} defaultValue={value}>
				{options.map(([key, text]) => (
					<option key={key} value={key}>
						{text ?? key}
					</option>
				))}
			</select>
			<div data-by={by}>
				<Choice {...{ by, value, options }} />
			</div>
		</div>
	);
}
export function Check(props: { id: string; name: string; on?: boolean }) {
	const { id, name, on = false } = props;
	const by = `${id}-name`;
	return (
		// The label belongs to the first control in it, the native one.
		<label className="switch">
			<input {...behind} id={id} type="checkbox" defaultChecked={on} />
			<span data-by={by}>
				<Flip {...{ by, on }} />
			</span>
			<span id={by}>{name}</span>
		</label>
	);
}
/** [name, id of the value, first value] */
export function Readings(props: {
	items: [ReactNode, string, string?][];
	className?: string;
	names?: string[];
}) {
	return (
		<dl className={`readings ${props.className ?? ""}`}>
			{props.items.map(([name, id, first], i) => (
				<div key={id}>
					<dt id={props.names?.[i]}>{name}</dt>
					<dd id={id}>{first}</dd>
				</div>
			))}
		</dl>
	);
}
export const Version = ({ version }: { version: string }) => (
	<Badge asChild variant="outline" className="version">
		<a href="/physz">PhysZ {version}</a>
	</Badge>
);
