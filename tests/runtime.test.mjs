import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import { act } from "react";
import { createComponents } from "../src/components.js";
import { extractConversationData } from "../src/extractor.js";
import {
	captureStyleTemplates,
	mountArchivedComponent,
} from "../src/runtime.js";

const fixture = new URL("../fixtures/mysql-live.html", import.meta.url);
const available = fs.existsSync(fixture);
const doc = available
	? new JSDOM(fs.readFileSync(fixture, "utf8"), {
			virtualConsole: new VirtualConsole(),
		}).window.document
	: null;
const records = doc ? extractConversationData(doc).components : [];
const templates = doc ? captureStyleTemplates(doc) : {};
function setup() {
	const dom = new JSDOM('<!doctype html><div id="root"></div>');
	global.window = dom.window;
	global.document = dom.window.document;
	global.DOMParser = dom.window.DOMParser;
	global.IS_REACT_ACT_ENVIRONMENT = true;
	return dom.window.document.getElementById("root");
}
async function mount(record, options) {
	let app;
	const root = setup();
	await act(async () => {
		app = mountArchivedComponent(root, record, templates, options);
	});
	return { root, app };
}
async function click(button) {
	assert.ok(button, "expected control");
	await act(async () => {
		button.click();
	});
}
function button(root, text) {
	return [...root.querySelectorAll("button")].find(
		(n) => n.textContent === text,
	);
}

test("all five genuine components compile, mount, and cover every generated element type", {
	skip: !available,
}, async () => {
	assert.equal(records.length, 5);
	for (const record of records) {
		const { root, app } = await mount(record);
		assert.equal(root.querySelector("[data-offline-runtime-error]"), null);
		assert.deepEqual([...app.unsupported], []);
		assert.ok(root.textContent.length > 1000);
		if (record.code.includes('__dil.jsx("svg"'))
			assert.ok(root.querySelector('[data-d-component="svg"]'));
		assert.equal(root.querySelector("[data-offline-pending]"), null);
		await act(async () => app.unmount());
	}
});
test("SQL WHERE changes table rows through the archived original handler", {
	skip: !available,
}, async () => {
	const rec = records.find((r) => r.code.includes("querySteps"));
	const { root, app } = await mount(rec);
	const b = button(root, "WHERE");
	assert.ok(b);
	assert.equal(b.dataset.color, "secondary");
	await click(b);
	assert.equal(b.dataset.color, "primary");
	assert.equal(app.getState().logicalStep, "WHERE");
	const tables = [...root.querySelectorAll('[data-d-component="table"]')];
	assert.ok(
		tables.some(
			(t) =>
				t.querySelectorAll("tr").length === 3 &&
				t.textContent.includes("李四") &&
				t.textContent.includes("王五"),
		),
	);
	await act(async () => app.unmount());
});
test("locking controls, radio groups, quiz submit/reset and FAQ preserve original state", {
	skip: !available,
}, async () => {
	const rec = records.find((r) => r.code.includes("heldLock"));
	const { root, app } = await mount(rec);
	await click(button(root, "普通 SELECT"));
	assert.equal(app.getState().requestedLock, "plain");
	assert.ok(root.textContent.includes("可以继续"));
	const radio = root.querySelector('[role="radio"][value="0"]');
	if (radio) {
		await click(radio);
		assert.equal(radio.getAttribute("aria-checked"), "true");
	}
	for (const group of root.querySelectorAll('[role="radiogroup"]'))
		await click(group.querySelector('[role="radio"]'));
	await click(button(root, "提交答案并查看解析"));
	assert.equal(app.getState().lockingSubmitted, true);
	assert.ok(root.textContent.includes("正确答案"));
	await click(button(root, "重新练习"));
	assert.equal(app.getState().lockingSubmitted, false);
	assert.deepEqual(app.getState().lockingAnswers, {});
	const faq = [...root.querySelectorAll('[data-d-component="pressable"]')].find(
		(n) => n.textContent.includes("2. InnoDB"),
	);
	await click(faq);
	assert.equal(app.getState().lockFaqOpen, 1);
	await act(async () => app.unmount());
});
test("resolved SQL widgets preserve complete text, original highlighter markup, renderer and theme", {
	skip: !available,
}, async () => {
	for (const record of records) {
		const { root, app } = await mount(record);
		assert.equal(root.className, templates.root.className);
		assert.equal(root.parentElement.getAttribute("data-theme"), "light");
		for (const ref of record.contentReferences.filter(
			(r) => r.category === "code_block",
		))
			assert.ok(
				root.textContent.includes(ref.data.content),
				`missing ${ref.data.content.slice(0, 40)}`,
			);
		assert.ok(root.querySelector(".text-codex-syntax-keyword"));
		await act(async () => app.unmount());
	}
});
test("native quiz preserves selected server answer and supports fresh eight-question single/multi/binary attempt", {
	skip: !available,
}, async () => {
	const rec = records[2],
		server = Object.values(rec.appData.opGenui.componentResults).find(
			(c) => c.componentName === "LearningQuiz",
		).state;
	const { root, app } = await mount(rec);
	let quiz = root.querySelector("[data-offline-learning-quiz]");
	assert.ok(quiz.textContent.includes("4/8"));
	assert.equal(
		quiz.querySelector('[data-quiz-value="C"]').getAttribute("aria-pressed"),
		"true",
	);
	const original = new JSDOM(templates.quizTemplates[rec.messageId]).window
		.document;
	const shell = original.querySelector("[data-d-has-border]");
	const restored = quiz.querySelector("[data-d-has-border]");
	assert.equal(restored.className, shell.className);
	assert.equal(restored.getAttribute("style"), shell.getAttribute("style"));
	assert.equal(
		quiz.querySelector('[aria-label="上一题"]').className,
		original.querySelector('[aria-label="上一题"]').className,
	);
	assert.ok(quiz.querySelector('[aria-label="提示"] svg path'));
	assert.ok(quiz.querySelector('[aria-label="分享"] svg path'));
	await click(button(quiz, "重新练习"));
	for (let index = 0; index < 8; index++) {
		quiz = root.querySelector("[data-offline-learning-quiz]");
		assert.ok(quiz.textContent.includes(`${index + 1}/8`));
		for (const value of server.questions[index].correct_values)
			await click(quiz.querySelector(`[data-quiz-value="${value}"]`));
		await click(button(quiz, "检查答案"));
		for (const value of server.questions[index].correct_values) {
			const option = quiz.querySelector(`[data-quiz-value="${value}"]`);
			assert.equal(option.getAttribute("aria-disabled"), "true");
			assert.ok(option.querySelector('[style*="green-500"]'));
			assert.ok(
				option.textContent.includes(
					server.questions[index].options.find((o) => o.value === value)
						.feedback,
				),
			);
		}
		await click(button(quiz, "下一步"));
	}
	assert.ok(quiz.textContent.includes("答对 8 / 8 题"));
	await click(button(quiz, "重新练习"));
	assert.ok(quiz.textContent.includes("1/8"));
	await act(async () => app.unmount());
});
test("follow-up buttons expose the complete original prompt locally and citation popovers retain source URLs", {
	skip: !available,
}, async () => {
	const actions = [],
		{ root, app } = await mount(records[4], {
			onAction: (a) => actions.push(a),
		});
	await click(
		[...root.querySelectorAll("button")].find((b) =>
			b.textContent.includes("继续第六阶段"),
		),
	);
	assert.equal(actions.length, 1);
	assert.ok(actions[0].prompt.includes("两阶段提交"));
	assert.equal(
		root.ownerDocument.querySelector("#offline-followup-prompt textarea").value,
		actions[0].prompt,
	);
	const cite = root.querySelector("[data-offline-citation]");
	await click(cite.querySelector("button"));
	assert.ok(cite.querySelector('a[href^="https://dev.mysql.com/"]'));
	await act(async () => app.unmount());
});
test("a handled open-link action reaches the parent callback and follow-ups remain local", {
	skip: !available,
}, async () => {
	const actions = [],
		{ root, app } = await mount(records[4], {
			onAction: (a) => {
				actions.push(a);
				return a.type === "open-link";
			},
		});
	const cite = root.querySelector("[data-offline-citation]");
	await click(cite.querySelector("button"));
	await click(cite.querySelector("a"));
	assert.equal(actions[0].type, "open-link");
	assert.ok(actions[0].url.startsWith("https://dev.mysql.com/"));
	assert.equal(
		root.ownerDocument.querySelector("#offline-followup-prompt"),
		null,
	);
	await click(
		[...root.querySelectorAll("button")].find((b) =>
			b.textContent.includes("继续第六阶段"),
		),
	);
	assert.equal(
		root.ownerDocument.querySelector("#offline-followup-prompt textarea").value,
		actions[1].prompt,
	);
	await act(async () => app.unmount());
});
test("React render failure calls onError and never reports onReady", async () => {
	const errors = [],
		ready = [];
	const root = setup(),
		previous = console.error;
	console.error = () => {};
	try {
		await act(async () =>
			mountArchivedComponent(
				root,
				{
					code: 'DIL.render(__dil.jsx(()=>{throw new Error("broken fixture")}));',
				},
				{},
				{ onError: (e) => errors.push(e), onReady: (r) => ready.push(r) },
			),
		);
	} finally {
		console.error = previous;
	}
	assert.equal(errors.length, 1);
	assert.equal(ready.length, 0);
	assert.ok(root.querySelector("[data-offline-runtime-error]"));
});
test("original SQL toolbar toggles wrapping, scrolls, and copies exact archived SQL", {
	skip: !available,
}, async () => {
	const { root, app } = await mount(records[0]);
	const block = root.querySelector("[data-offline-code-block]");
	const pre = block.querySelector("pre"),
		wrap = block.querySelector('[aria-label="启用自动换行"]');
	assert.equal(pre.style.whiteSpace, "pre");
	await click(wrap);
	assert.equal(pre.style.whiteSpace, "pre-wrap");
	assert.equal(wrap.getAttribute("aria-pressed"), "true");
	await click(wrap);
	assert.equal(pre.style.whiteSpace, "pre");
	const copied = [];
	Object.defineProperty(root.ownerDocument.defaultView.navigator, "clipboard", {
		configurable: true,
		value: { writeText: async (value) => copied.push(value) },
	});
	await click(block.querySelector('[aria-label="复制"]'));
	assert.deepEqual(copied, [records[0].contentReferences[0].data.content]);
	const scroll = block.querySelector(".chatgpt-code-scrollport");
	Object.defineProperty(scroll, "scrollHeight", { value: 500 });
	await click(block.querySelector('[aria-label="滚动到底部"]'));
	assert.equal(scroll.scrollTop, 500);
	await act(async () => app.unmount());
});
test("SQL copy falls back to selected textarea and local copy command when clipboard permission fails", {
	skip: !available,
}, async () => {
	const { root, app } = await mount(records[0]);
	const block = root.querySelector("[data-offline-code-block]");
	Object.defineProperty(root.ownerDocument.defaultView.navigator, "clipboard", {
		configurable: true,
		value: {
			writeText: async () => {
				throw new Error("denied");
			},
		},
	});
	let copied;
	root.ownerDocument.execCommand = (command) => {
		assert.equal(command, "copy");
		copied = root.ownerDocument.querySelector("textarea").value;
		return true;
	};
	await click(block.querySelector('[aria-label="复制"]'));
	assert.equal(copied, records[0].contentReferences[0].data.content);
	assert.equal(root.ownerDocument.querySelector("textarea"), null);
	await act(async () => app.unmount());
});
test("citation popover does not emit executable or local-file URLs", async () => {
	const { root, app } = await mount({
		code: 'DIL.render(__dil.jsx(Cite,{__resolutionId:"cite"}));',
		appData: {
			opGenui: {
				componentResults: {
					cite: {
						state: {
							items: [
								{
									url: "javascript:alert(1)",
									source_label: "source",
									title: "bad",
								},
								{ url: "file:///C:/private", title: "local" },
								{ url: "https://example.com/source", title: "valid" },
							],
						},
					},
				},
			},
		},
	});
	await click(root.querySelector("[data-offline-citation] button"));
	assert.deepEqual(
		[...root.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")),
		["https://example.com/source"],
	);
	await act(async () => app.unmount());
});
test("citation popover uses native button trigger with sibling dialog, closes on Escape with focus return and outside pointerdown", async () => {
	const { root, app } = await mount({
		code: 'DIL.render(__dil.jsx(Cite,{__resolutionId:"cite"}));',
		appData: {
			opGenui: {
				componentResults: {
					cite: {
						state: {
							items: [
								{
									url: "https://example.com/docs",
									source_label: "Docs",
									title: "Reference Docs",
								},
							],
						},
					},
				},
			},
		},
	});
	const wrapper = root.querySelector("[data-offline-citation]");
	const trigger = wrapper.querySelector('button[type="button"]');
	assert.ok(trigger, "expected native button trigger");
	assert.equal(trigger.getAttribute("aria-expanded"), "false");
	assert.equal(wrapper.querySelector('[role="dialog"]'), null);
	await click(trigger);
	const dialog = wrapper.querySelector('[role="dialog"]');
	assert.ok(dialog, "expected sibling dialog");
	assert.equal(trigger.getAttribute("aria-expanded"), "true");
	assert.equal(
		trigger.contains(dialog),
		false,
		"dialog must be a sibling rather than descendant of button",
	);
	const link = dialog.querySelector('a[href="https://example.com/docs"]');
	assert.ok(link);
	assert.equal(trigger.contains(link), false);
	link.focus();
	await act(async () => {
		root.ownerDocument.dispatchEvent(
			new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
				key: "Escape",
				bubbles: true,
			}),
		);
	});
	assert.equal(wrapper.querySelector('[role="dialog"]'), null);
	assert.equal(trigger.getAttribute("aria-expanded"), "false");
	assert.equal(root.ownerDocument.activeElement, trigger);
	await click(trigger);
	assert.ok(wrapper.querySelector('[role="dialog"]'));
	await act(async () => {
		wrapper.querySelector('[role="dialog"]').dispatchEvent(
			new root.ownerDocument.defaultView.Event("pointerdown", {
				bubbles: true,
			}),
		);
	});
	assert.ok(
		wrapper.querySelector('[role="dialog"]'),
		"pointerdown inside popover should not close it",
	);
	await act(async () => {
		root.ownerDocument.body.dispatchEvent(
			new root.ownerDocument.defaultView.Event("pointerdown", {
				bubbles: true,
			}),
		);
	});
	assert.equal(
		wrapper.querySelector('[role="dialog"]'),
		null,
		"outside pointerdown should close popover",
	);
	await act(async () => app.unmount());
});
test("native LearningQuiz toggles option on Enter and Space when event target is a descendant node", async () => {
	const nativeQuizHtml =
		'<div data-d-has-border=""><div class="MarkdownContent"><p>Placeholder</p></div><div><div><div role="group"><span data-d-component="text">A</span><div class="MarkdownContent"><p>Option</p></div></div></div></div><button type="button" aria-label="复制测验"></button><button type="button">检查答案</button></div>';
	const record = {
		messageId: "quiz-msg",
		code: 'DIL.render(__dil.jsx(LearningQuiz,{__resolutionId:"q1"}));',
		appData: {
			opGenui: {
				componentResults: {
					q1: {
						state: {
							questions: [
								{
									question: "Pick one",
									type: "multi_select",
									options: [
										{ value: "A", label: "First" },
										{ value: "B", label: "Second" },
									],
									correct_values: ["A"],
								},
							],
						},
					},
				},
			},
		},
	};
	const root = setup();
	let app;
	await act(async () => {
		app = mountArchivedComponent(root, record, {
			quizTemplates: { "quiz-msg": nativeQuizHtml },
		});
	});
	const firstOption = root.querySelector('[data-quiz-value="A"]');
	const firstChildP = firstOption.querySelector("p");
	assert.ok(firstChildP);
	assert.equal(firstOption.getAttribute("aria-pressed"), "false");
	await act(async () => {
		firstChildP.dispatchEvent(
			new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
				key: "Enter",
				bubbles: true,
			}),
		);
	});
	assert.equal(
		root.querySelector('[data-quiz-value="A"]').getAttribute("aria-pressed"),
		"true",
	);
	const secondChildP = root.querySelector('[data-quiz-value="B"] p');
	await act(async () => {
		secondChildP.dispatchEvent(
			new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
				key: " ",
				bubbles: true,
			}),
		);
	});
	assert.equal(
		root.querySelector('[data-quiz-value="B"]').getAttribute("aria-pressed"),
		"true",
	);
	await act(async () => app.unmount());
});
test("saved keyed view state initializes actual interactive controls", async () => {
	const { root, app } = await mount({
		constants: {},
		viewState: { demo: 5 },
		code: 'DIL.render(__dil.jsx(()=>{const [v,s]=DIL.useState(1,{key:"demo"});return __dil.jsx("button",{onClick:()=>s(v+1)},v)}));',
	});
	assert.equal(root.textContent, "5");
	await click(root.querySelector("button"));
	assert.equal(app.getState().demo, 6);
	await act(async () => app.unmount());
});

test("radio orientation uses original CSS row/col tokens and vertical choices remain interactive", async () => {
	const code =
		'DIL.render(__dil.jsx(()=>{const [v,s]=DIL.useState("a",{key:"answer"});return __dil.jsx("box",null,__dil.jsx("radio-group",{direction:"vertical",value:v,onChange:s},__dil.jsx("radio",{value:"a"},"A"),__dil.jsx("radio",{value:"b"},"B")),__dil.jsx("radio-group",{direction:"horizontal"},__dil.jsx("radio",{value:"a"},"A")))}));';
	const { root, app } = await mount({ code });
	const groups = root.querySelectorAll('[role="radiogroup"]');
	assert.equal(groups[0].getAttribute("data-direction"), "col");
	assert.equal(groups[1].getAttribute("data-direction"), "row");
	await click(groups[0].querySelector('[value="b"]'));
	assert.equal(app.getState().answer, "b");
	await act(async () => app.unmount());
});

test("semantic surface tokens and full radius retain the visible quiz progress track", async () => {
	const { root, app } = await mount({
		code: 'DIL.render(__dil.jsx("box",{background:"surface-tertiary",height:"6px",radius:"full",clip:true},__dil.jsx("box",{background:"rgba(34,120,204,0.85)",height:"100%",width:"10%"})));',
	});
	const track = root.querySelector('[data-d-component="box"]');
	assert.equal(track.style.backgroundColor, "var(--color-surface-tertiary)");
	assert.equal(track.style.borderRadius, "9999px");
	assert.equal(track.style.height, "6px");
	assert.equal(track.style.overflow, "hidden");
	assert.equal(track.firstElementChild.style.width, "10%");
	await act(async () => app.unmount());
});

test("default grid items keep each label and widget in one cell; explicit transparent remains supported", async () => {
	const { root, app } = await mount({
		code: 'DIL.render(__dil.jsx("grid",{columns:2,gap:3},__dil.jsx("grid-item",null,__dil.jsx("text",null,"Connection A"),__dil.jsx("text",null,"SQL A")),__dil.jsx("grid-item",{variant:"transparent"},__dil.jsx("text",null,"Connection B")),__dil.jsx("grid-item",null,__dil.jsx("text",null,"Single child"))));',
	});
	const items = root.querySelectorAll('[data-d-component="grid-item"]');
	assert.equal(items[0].hasAttribute("data-d-variant"), false);
	assert.equal(items[0].style.gap, "");
	assert.equal(items[0].getAttribute("data-d-direction"), "col");
	assert.equal(items[0].children.length, 2);
	assert.equal(items[1].getAttribute("data-d-variant"), "transparent");
	assert.equal(items[2].getAttribute("data-d-variant"), "transparent");
	await act(async () => app.unmount());
});

test("real MySQL radio and grid layout attributes match the original page across all five answers", {
	skip: !available,
}, async () => {
	for (const record of records) {
		const original = doc.querySelector(
				`[data-dil-message-id="${record.messageId}"]`,
			),
			{ root, app } = await mount(record);
		const originalGroups = [
				...original.querySelectorAll('[data-d-component="radio-group"]'),
			],
			groups = [...root.querySelectorAll('[data-d-component="radio-group"]')];
		assert.equal(groups.length, originalGroups.length);
		groups.forEach((g, i) => {
			assert.equal(
				g.getAttribute("data-direction"),
				originalGroups[i].getAttribute("data-direction"),
			);
		});
		const originalItems = [
				...original.querySelectorAll('[data-d-component="grid-item"]'),
			],
			items = [...root.querySelectorAll('[data-d-component="grid-item"]')];
		assert.equal(items.length, originalItems.length);
		items.forEach((item, i) => {
			assert.equal(
				item.getAttribute("data-d-variant"),
				originalItems[i].getAttribute("data-d-variant"),
				`${record.messageId} item ${i} children ${item.children.length}/${originalItems[i].children.length}: ${item.textContent.slice(0, 80)}`,
			);
			assert.equal(item.style.gap, originalItems[i].style.gap);
		});
		await act(async () => app.unmount());
	}
});

test("fallback follow-up modal in runtime exposes accessible dialog and labeled textarea", async () => {
	const code =
		'DIL.render(__dil.jsx("button",{onClick:()=>GenUI.issueNewTurn("继续解释两阶段提交")}, "继续提问"));';
	const { root, app } = await mount({ code });
	const trigger = root.querySelector("button");
	trigger.focus();
	await click(trigger);
	const dialog = root.ownerDocument.getElementById("offline-followup-prompt");
	assert.ok(dialog, "expected #offline-followup-prompt dialog");
	assert.equal(dialog.hasAttribute("open"), true);
	assert.equal(dialog.hasAttribute("aria-label"), false);
	const headingId = dialog.getAttribute("aria-labelledby");
	const descId = dialog.getAttribute("aria-describedby");
	assert.ok(headingId && descId);
	assert.ok(root.ownerDocument.getElementById(headingId)?.textContent.trim());
	assert.ok(
		root.ownerDocument
			.getElementById(descId)
			?.textContent.includes("已保留原始提问"),
	);
	const textarea = dialog.querySelector("textarea");
	assert.equal(textarea.value, "继续解释两阶段提交");
	const label = dialog.querySelector(`label[for="${textarea.id}"]`);
	assert.ok(label && label.textContent.trim());
	assert.equal(textarea.getAttribute("aria-describedby"), descId);
	const closeBtn = dialog.querySelector('button[type="button"]');
	assert.equal(closeBtn.textContent, "关闭");
	closeBtn.click();
	assert.equal(dialog.hasAttribute("open"), false);
	assert.equal(root.ownerDocument.activeElement, trigger);
	await act(async () => app.unmount());
});

test("segmented-control forwards aria-label, aria-labelledby, and aria-describedby with fallback only when unlabeled", async () => {
	const code =
		'DIL.render(__dil.jsx("box",null,' +
		'__dil.jsx("segmented-control",{value:"a",options:["a","b"],"aria-label":"指标切换","aria-describedby":"metric-help"}),' +
		'__dil.jsx("segmented-control",{value:"a",options:["a","b"],"aria-labelledby":"group-title","aria-label":"ignored-when-labelledby"}),' +
		'__dil.jsx("segmented-control",{value:"a",options:["a","b"]})' +
		"));";
	const { root, app } = await mount({ code });
	const groups = root.querySelectorAll(
		'[data-d-component="segmented-control"] [role="radiogroup"]',
	);
	assert.equal(groups.length, 3);
	assert.equal(groups[0].getAttribute("aria-label"), "指标切换");
	assert.equal(groups[0].getAttribute("aria-describedby"), "metric-help");
	assert.equal(groups[0].hasAttribute("aria-labelledby"), false);
	assert.equal(groups[1].getAttribute("aria-labelledby"), "group-title");
	assert.equal(groups[1].hasAttribute("aria-label"), false);
	assert.equal(groups[2].getAttribute("aria-label"), "Options");
	assert.equal(groups[2].hasAttribute("aria-labelledby"), false);
	await act(async () => app.unmount());
});

test("segmented-control uses roving tabindex, skips disabled options, moves focus on arrow keys, and injects target-size/focus styles", async () => {
	const code =
		'DIL.render(__dil.jsx(()=>{const [v,s]=DIL.useState("a",{key:"seg"});return __dil.jsx("segmented-control",{value:v,onChange:s,options:[{value:"a",label:"One"},{value:"b",label:"Two",disabled:true},{value:"c",label:"Three"}]});}));';
	const { root, app } = await mount({ code });
	const buttons = [
		...root.querySelectorAll(
			'[data-d-component="segmented-control"] [role="radio"]',
		),
	];
	assert.deepEqual(
		buttons.map((b) => b.tabIndex),
		[0, -1, -1],
	);
	const style = root.querySelector(
		'[data-d-component="segmented-control"] style[data-offline-radio-style]',
	);
	assert.ok(
		style &&
			style.textContent.includes("min-width:24px") &&
			style.textContent.includes("min-height:32px") &&
			style.textContent.includes(":focus-visible"),
	);
	buttons[0].focus();
	let event;
	await act(async () => {
		event = new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
			key: "ArrowRight",
			bubbles: true,
			cancelable: true,
		});
		buttons[0].dispatchEvent(event);
	});
	assert.equal(event.defaultPrevented, true);
	assert.equal(app.getState().seg, "c");
	assert.equal(buttons[2].getAttribute("aria-checked"), "true");
	assert.equal(root.ownerDocument.activeElement, buttons[2]);
	assert.deepEqual(
		buttons.map((b) => b.tabIndex),
		[-1, -1, 0],
	);
	await act(async () => {
		event = new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
			key: "ArrowDown",
			bubbles: true,
			cancelable: true,
		});
		buttons[2].dispatchEvent(event);
	});
	assert.equal(app.getState().seg, "a");
	assert.equal(root.ownerDocument.activeElement, buttons[0]);
	assert.deepEqual(
		buttons.map((b) => b.tabIndex),
		[0, -1, -1],
	);
	await act(async () => {
		event = new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
			key: "ArrowUp",
			bubbles: true,
			cancelable: true,
		});
		buttons[0].dispatchEvent(event);
	});
	assert.equal(app.getState().seg, "c");
	assert.equal(root.ownerDocument.activeElement, buttons[2]);
	await act(async () => app.unmount());
});

test("radio-group omits container tabIndex and outline:none, falls back to first enabled option when unselected, and navigates with arrows", async () => {
	const code =
		'DIL.render(__dil.jsx(()=>{const [v,s]=DIL.useState("",{key:"choice"});return __dil.jsx("radio-group",{value:v,onChange:s},__dil.jsx("radio",{value:"a",disabled:true},"A"),__dil.jsx("radio",{value:"b"},"B"),__dil.jsx("radio",{value:"c"},"C"));}));';
	const { root, app } = await mount({ code });
	const group = root.querySelector('[data-d-component="radio-group"]');
	assert.equal(group.hasAttribute("tabindex"), false);
	assert.equal(group.style.outline, "");
	const style = group.querySelector("style[data-offline-radio-style]");
	assert.ok(
		style &&
			style.textContent.includes("min-width:24px") &&
			style.textContent.includes("min-height:24px") &&
			style.textContent.includes(":focus-visible"),
	);
	const buttons = [...group.querySelectorAll('[role="radio"]')];
	assert.deepEqual(
		buttons.map((b) => b.tabIndex),
		[-1, 0, -1],
	);
	buttons[1].focus();
	let event;
	await act(async () => {
		event = new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
			key: "ArrowDown",
			bubbles: true,
			cancelable: true,
		});
		buttons[1].dispatchEvent(event);
	});
	assert.equal(event.defaultPrevented, true);
	assert.equal(app.getState().choice, "c");
	assert.equal(buttons[2].getAttribute("aria-checked"), "true");
	assert.equal(root.ownerDocument.activeElement, buttons[2]);
	assert.deepEqual(
		buttons.map((b) => b.tabIndex),
		[-1, -1, 0],
	);
	await act(async () => {
		event = new root.ownerDocument.defaultView.KeyboardEvent("keydown", {
			key: "ArrowLeft",
			bubbles: true,
			cancelable: true,
		});
		buttons[2].dispatchEvent(event);
	});
	assert.equal(app.getState().choice, "b");
	assert.equal(root.ownerDocument.activeElement, buttons[1]);
	assert.deepEqual(
		buttons.map((b) => b.tabIndex),
		[-1, 0, -1],
	);
	await act(async () => app.unmount());
});

test("unselected segmented-control assigns tabIndex 0 to first enabled option and handles all-disabled groups", async () => {
	const code =
		'DIL.render(__dil.jsx("box",null,__dil.jsx("segmented-control",{value:"",options:[{value:"x",label:"X",disabled:true},{value:"y",label:"Y"},{value:"z",label:"Z"}]}),__dil.jsx("segmented-control",{value:"x",disabled:true,options:["x","y"]})));';
	const { root, app } = await mount({ code });
	const groups = root.querySelectorAll(
		'[data-d-component="segmented-control"]',
	);
	assert.deepEqual(
		[...groups[0].querySelectorAll('[role="radio"]')].map((b) => b.tabIndex),
		[-1, 0, -1],
	);
	assert.deepEqual(
		[...groups[1].querySelectorAll('[role="radio"]')].map((b) => b.tabIndex),
		[-1, -1],
	);
	await act(async () => app.unmount());
});

test("LearningQuiz native template branch scores, renders feedback paragraphs, advances, and resets without external fixtures", async () => {
	const nativeHtml = `<div data-d-has-border="true">
  <header>
   <button aria-label="上一题">Prev</button>
   <span data-d-component="text">1/2</span>
   <button aria-label="下一题">Next</button>
   <button aria-label="提示">Hint</button>
   <button aria-label="复制测验">Copy</button>
   <button aria-label="分享">Share</button>
  </header>
  <div><div class="MarkdownContent"><p>Prompt</p></div></div>
  <div class="options">
   <div class="option-wrapper">
    <div role="group">
     <div class="circle"><span data-d-component="text">A</span></div>
     <div class="option-body"><div class="MarkdownContent"><p>Choice</p></div></div>
    </div>
   </div>
  </div>
  <footer><button><span>检查答案</span></button></footer>
 </div>`;
	const record = {
		messageId: "synthetic-native-quiz",
		code: 'DIL.render(__dil.jsx(LearningQuiz,{__resolutionId:"quiz-1",title:"SQL Quiz"}));',
		appData: {
			opGenui: {
				componentResults: {
					"quiz-1": {
						state: {
							questions: [
								{
									question: "Which clause filters rows?",
									hint: "Think before GROUP BY",
									correct_values: ["B"],
									options: [
										{
											value: "A",
											label: "ORDER BY",
											feedback: "ORDER BY sorts output rows.",
										},
										{
											value: "B",
											label: "WHERE",
											feedback: "WHERE filters rows before grouping.",
										},
										{
											value: "C",
											label: "LIMIT",
											feedback: "LIMIT caps result count.",
										},
									],
								},
								{
									question: "Select all DDL statements",
									question_type: "multi_select",
									correctValues: ["X", "Y"],
									options: [
										{
											value: "X",
											label: "CREATE",
											feedback: "CREATE defines schema objects.",
										},
										{
											value: "Y",
											label: "ALTER",
											feedback: "ALTER modifies schema objects.",
										},
										{
											value: "Z",
											label: "SELECT",
											feedback: "SELECT queries data.",
										},
									],
								},
							],
						},
					},
				},
			},
		},
	};
	const localTemplates = {
		classes: { text: { className: "quiz-text-sm" } },
		quizTemplates: { "synthetic-native-quiz": nativeHtml },
	};
	let app;
	const root = setup();
	await act(async () => {
		app = mountArchivedComponent(root, record, localTemplates);
	});
	const getQuiz = () => root.querySelector("[data-offline-learning-quiz]");
	assert.ok(getQuiz().textContent.includes("1/2"));
	assert.equal(
		getQuiz().querySelector('[data-offline-quiz-action="advance"]').disabled,
		true,
	);

	// Open hint, select an option, then verify external in-progress reset clears selection and closes hint
	await click(getQuiz().querySelector('[aria-label="提示"]'));
	assert.equal(
		getQuiz().querySelector("[data-offline-quiz-hint]").textContent,
		"Think before GROUP BY",
	);
	await click(getQuiz().querySelector('[data-quiz-value="A"]'));
	assert.equal(
		getQuiz()
			.querySelector('[data-quiz-value="A"]')
			.getAttribute("aria-pressed"),
		"true",
	);
	await click(button(getQuiz(), "重新练习"));
	assert.equal(getQuiz().querySelector("[data-offline-quiz-hint]"), null);
	assert.equal(
		getQuiz()
			.querySelector('[data-quiz-value="A"]')
			.getAttribute("aria-pressed"),
		"false",
	);
	assert.equal(
		getQuiz().querySelector('[data-offline-quiz-action="advance"]').disabled,
		true,
	);

	// Question 1: pick wrong answer A, open hint, check answer, verify feedback paragraphs
	await click(getQuiz().querySelector('[aria-label="提示"]'));
	await click(getQuiz().querySelector('[data-quiz-value="A"]'));
	await click(getQuiz().querySelector('[data-offline-quiz-action="advance"]'));
	const optAFeedback = getQuiz().querySelector(
		'[data-quiz-value="A"] p[data-d-component="text"]',
	);
	const optBFeedback = getQuiz().querySelector(
		'[data-quiz-value="B"] p[data-d-component="text"]',
	);
	const optCFeedback = getQuiz().querySelector(
		'[data-quiz-value="C"] p[data-d-component="text"]',
	);
	assert.equal(optAFeedback.textContent, "ORDER BY sorts output rows.");
	assert.equal(optAFeedback.className, "quiz-text-sm");
	assert.equal(optAFeedback.getAttribute("data-d-size"), "sm");
	assert.equal(optAFeedback.style.color, "var(--color-text-secondary)");
	assert.equal(optBFeedback.textContent, "WHERE filters rows before grouping.");
	assert.equal(optCFeedback, null);
	assert.equal(
		getQuiz().querySelector('[data-offline-quiz-action="advance"]').textContent,
		"下一步",
	);

	// Advance to question 2 (multi_select with camelCase correctValues)
	await click(getQuiz().querySelector('[data-offline-quiz-action="advance"]'));
	assert.ok(getQuiz().textContent.includes("2/2"));
	await click(getQuiz().querySelector('[data-quiz-value="X"]'));
	await click(getQuiz().querySelector('[data-quiz-value="Y"]'));
	await click(getQuiz().querySelector('[data-offline-quiz-action="advance"]'));
	assert.equal(
		getQuiz().querySelector('[data-quiz-value="X"] p[data-d-component="text"]')
			.textContent,
		"CREATE defines schema objects.",
	);
	assert.equal(
		getQuiz().querySelector('[data-quiz-value="Y"] p[data-d-component="text"]')
			.textContent,
		"ALTER modifies schema objects.",
	);

	// Advance to completion summary and verify score + summary feedback paragraphs
	await click(getQuiz().querySelector('[data-offline-quiz-action="advance"]'));
	assert.ok(getQuiz().textContent.includes("练习已完成：答对 1 / 2 题"));
	const summaryFeedback = [
		...getQuiz().querySelectorAll(
			'p[data-d-component="text"][data-d-size="sm"]',
		),
	];
	assert.ok(
		summaryFeedback.some(
			(p) =>
				p.textContent === "你的回答：ORDER BY。ORDER BY sorts output rows." &&
				p.className === "quiz-text-sm",
		),
	);
	assert.ok(
		summaryFeedback.some(
			(p) =>
				p.textContent ===
					"正确答案：WHERE。WHERE filters rows before grouping." &&
				p.style.color === "var(--color-text-secondary)",
		),
	);
	assert.ok(
		summaryFeedback.some(
			(p) =>
				p.textContent === "正确答案：CREATE。CREATE defines schema objects.",
		),
	);
	assert.ok(
		summaryFeedback.some(
			(p) =>
				p.textContent === "正确答案：ALTER。ALTER modifies schema objects.",
		),
	);

	// Restart from completion footer button resets index, answers, reviewed, hintOpen, and complete
	const restartBtn = getQuiz().querySelector(
		'[data-offline-quiz-action="restart"]',
	);
	assert.equal(restartBtn.textContent, "重新练习");
	await click(restartBtn);
	assert.ok(getQuiz().textContent.includes("1/2"));
	assert.equal(getQuiz().querySelector("[data-offline-quiz-hint]"), null);
	assert.equal(
		getQuiz()
			.querySelector('[data-quiz-value="A"]')
			.getAttribute("aria-pressed"),
		"false",
	);
	assert.equal(
		getQuiz().querySelector('[data-offline-quiz-action="advance"]').textContent,
		"检查答案",
	);
	await act(async () => app.unmount());
});

test("LearningQuiz fallback React branch scores, advances, resets, and preserves legacy ans behavior", async () => {
	const record = {
		code: `DIL.render(__dil.jsx(LearningQuiz,{title:"Fallback Quiz",questions:[
   {
    question:"Single choice question",
    correct_values:["B"],
    options:[
     {value:"A",label:"Wrong",feedback:"Not A"},
     {value:"B",label:"Right",feedback:"Yes B"}
    ]
   },
   {
    question:"Multi choice question",
    type:"multi_select",
    correctValues:["X","Y"],
    options:[
     {value:"X",label:"First",feedback:"X ok"},
     {value:"Y",label:"Second",feedback:"Y ok"},
     {value:"Z",label:"Third",feedback:"Z no"}
    ]
   }
  ]}));`,
	};
	let app;
	const root = setup();
	await act(async () => {
		app = mountArchivedComponent(root, record, {});
	});
	const getQuiz = () => root.querySelector("[data-offline-learning-quiz]");
	assert.ok(getQuiz().textContent.includes("1 / 2"));
	assert.equal(button(getQuiz(), "检查答案").disabled, true);

	// Pick wrong option A, check answer, then reset via in-progress reset button
	await click(getQuiz().querySelector('[data-quiz-value="A"]'));
	await click(button(getQuiz(), "检查答案"));
	assert.ok(getQuiz().textContent.includes("请对照解析查看正确答案"));
	assert.ok(getQuiz().textContent.includes("Not A"));
	await click(button(getQuiz(), "重新练习"));
	assert.ok(getQuiz().textContent.includes("1 / 2"));
	assert.equal(button(getQuiz(), "检查答案").disabled, true);

	// Answer Q1 correctly and advance to Q2
	await click(getQuiz().querySelector('[data-quiz-value="B"]'));
	await click(button(getQuiz(), "检查答案"));
	assert.ok(getQuiz().textContent.includes("回答正确"));
	await click(button(getQuiz(), "下一步"));
	assert.ok(getQuiz().textContent.includes("2 / 2"));

	// Answer Q2 (multi_select with toggle), check answer, and advance to completion
	await click(getQuiz().querySelector('[data-quiz-value="X"]'));
	await click(getQuiz().querySelector('[data-quiz-value="Z"]'));
	await click(getQuiz().querySelector('[data-quiz-value="Z"]'));
	await click(getQuiz().querySelector('[data-quiz-value="Y"]'));
	await click(button(getQuiz(), "检查答案"));
	assert.ok(getQuiz().textContent.includes("回答正确"));
	await click(button(getQuiz(), "下一步"));
	assert.ok(getQuiz().textContent.includes("练习已完成：答对 2 / 2 题"));

	// Reset from completion view returns to Q1
	await click(button(getQuiz(), "重新练习"));
	assert.ok(getQuiz().textContent.includes("1 / 2"));
	assert.equal(button(getQuiz(), "检查答案").disabled, true);
	await act(async () => app.unmount());

	// Verify legacy q.ans fallback stays active for single-question review while completion scoring keeps existing behavior
	const legacyRecord = {
		code: `DIL.render(__dil.jsx(LearningQuiz,{title:"Legacy Ans Quiz",questions:[
   {question:"Legacy question",ans:0,opts:["Zero","One"]}
  ]}));`,
	};
	const legacyRoot = setup();
	let legacyApp;
	await act(async () => {
		legacyApp = mountArchivedComponent(legacyRoot, legacyRecord, {});
	});
	const legacyQuiz = () =>
		legacyRoot.querySelector("[data-offline-learning-quiz]");
	await click(legacyQuiz().querySelector('[data-quiz-value="0"]'));
	await click(button(legacyQuiz(), "检查答案"));
	assert.ok(legacyQuiz().textContent.includes("回答正确"));
	await click(button(legacyQuiz(), "下一步"));
	assert.ok(legacyQuiz().textContent.includes("练习已完成：答对 0 / 1 题"));
	await act(async () => legacyApp.unmount());
});

test("repeated state updates with icons, math, code blocks, widgets, and LearningQuiz avoid DOMParser after mount", async () => {
	const root = setup();
	let parseCalls = 0;
	const originalParse = window.DOMParser.prototype.parseFromString;
	window.DOMParser.prototype.parseFromString = function (...args) {
		parseCalls++;
		return originalParse.apply(this, args);
	};
	try {
		const quizTemplate = `<div data-d-has-border="" class="quiz-card">
   <div>
    <span data-d-component="text">1/2</span>
    <button aria-label="上一题">上一题</button>
    <button aria-label="下一题">下一题</button>
    <button aria-label="提示">提示</button>
    <button aria-label="复制测验">复制测验</button>
    <button aria-label="分享">分享</button>
   </div>
   <div class="MarkdownContent-prompt"><p>Prompt</p></div>
   <div>
    <div><div role="group"><div><span data-d-component="text">A</span></div><div class="MarkdownContent-opt"><p>Opt A</p></div></div></div>
    <div><div role="group"><div><span data-d-component="text">B</span></div><div class="MarkdownContent-opt"><p>Opt B</p></div></div></div>
   </div>
   <button><span>检查答案</span></button>
  </div>`;
		const customTemplates = {
			resourceMap: {
				"https://cdn.example/img.png": "data:image/png;base64,AA==",
			},
			icons: {
				check: {
					html: '<path d="M5 12l5 5L20 7"></path>',
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "2",
				},
				unused: { html: '<path d="M0 0"></path>', fill: "none" },
			},
			math: {
				"x^2": '<span class="katex">x<sup>2</sup></span>',
				unused_math: '<span class="katex">unused</span>',
			},
			codeBlocks: {
				"SELECT 1;":
					'<div class="contain-inline-size"><div class="chatgpt-code-scrollport"><pre><code>SELECT 1;</code></pre></div><button aria-label="启用自动换行">Wrap</button></div>',
				unused_code: "<pre><code>unused</code></pre>",
			},
			widgetHtml: {
				"w-1":
					'<div class="custom-widget"><img src="https://cdn.example/img.png"><span>ok</span></div>',
				"w-unused": "<div>unused</div>",
			},
			quizTemplates: { "msg-memo": quizTemplate },
		};
		const customRecord = {
			messageId: "msg-memo",
			clientDefinedWidgets: { "code-1": { refIndex: 0 }, "w-1": {} },
			contentReferences: [
				{
					category: "code_block",
					data: { content: "SELECT 1;", language: "sql" },
				},
			],
			appData: {
				opGenui: {
					componentResults: {
						quiz1: {
							state: {
								questions: [
									{
										question: "Q1",
										options: [
											{ value: "A", label: "Alpha", feedback: "Correct A" },
											{ value: "B", label: "Beta", feedback: "Wrong B" },
										],
										correct_values: ["A"],
										hint: "Hint 1",
									},
									{
										question: "Q2",
										options: [
											{ value: "A", label: "Gamma", feedback: "Wrong A" },
											{ value: "B", label: "Delta", feedback: "Correct B" },
										],
										correct_values: ["B"],
										hint: "Hint 2",
									},
								],
							},
						},
					},
				},
			},
			code: `DIL.render(__dil.jsx(()=>{
    const [val,setVal]=DIL.useState(0,{key:'val'});
    return __dil.jsx('box',null,
     __dil.jsx('text',null,'tick:'+val),
     __dil.jsx('slider',{min:0,max:100,value:val,onChange:setVal}),
     __dil.jsx('icon',{name:'check'}),
     __dil.jsx('math',{value:'x^2'}),
     __dil.jsx('__chatgptClientDefinedWidget',{invocationId:'code-1'}),
     __dil.jsx('__chatgptClientDefinedWidget',{invocationId:'w-1'}),
     __dil.jsx(LearningQuiz,{__resolutionId:'quiz1'})
    );
   }));`,
		};
		let app;
		await act(async () => {
			app = mountArchivedComponent(root, customRecord, customTemplates);
		});
		// Initial mount lazily parses only used templates (icon, math, codeBlock, widgetHtml, quiz cleanHTML + quiz DOM parse = 6)
		assert.equal(parseCalls, 6);
		assert.equal(
			root.querySelector('[data-offline-widget="w-1"] img').getAttribute("src"),
			"data:image/png;base64,AA==",
		);

		parseCalls = 0;
		const slider = root.querySelector('input[type="range"]');
		for (let i = 1; i <= 10; i++) {
			await act(async () => {
				slider.value = String(i * 10);
				slider.dispatchEvent(new window.Event("input", { bubbles: true }));
			});
		}
		assert.equal(app.getState().val, 100);
		assert.equal(parseCalls, 0);

		// CodeBlock word-wrap toggle works without invoking DOMParser
		const codeBlock = root.querySelector("[data-offline-code-block]");
		const pre = codeBlock.querySelector("pre");
		const wrapBtn = codeBlock.querySelector('[aria-label="启用自动换行"]');
		assert.equal(pre.style.whiteSpace, "pre");
		await click(wrapBtn);
		assert.equal(pre.style.whiteSpace, "pre-wrap");
		assert.equal(wrapBtn.getAttribute("aria-pressed"), "true");
		assert.equal(parseCalls, 0);

		// LearningQuiz interactions (select option, toggle hint, check answer, advance) invoke DOMParser zero times
		const quiz = root.querySelector("[data-offline-learning-quiz]");
		await click(quiz.querySelector('[data-quiz-value="A"]'));
		assert.equal(
			quiz.querySelector('[data-quiz-value="A"]').getAttribute("aria-pressed"),
			"true",
		);
		await click(quiz.querySelector('[data-offline-quiz-action="hint"]'));
		assert.ok(
			quiz
				.querySelector("[data-offline-quiz-hint]")
				.textContent.includes("Hint 1"),
		);
		await click(quiz.querySelector('[data-offline-quiz-action="advance"]'));
		assert.ok(quiz.textContent.includes("Correct A"));
		await click(quiz.querySelector('[data-offline-quiz-action="advance"]'));
		assert.ok(quiz.textContent.includes("2/2"));
		assert.equal(parseCalls, 0);

		await act(async () => app.unmount());
	} finally {
		window.DOMParser.prototype.parseFromString = originalParse;
	}
});

test("cleanHTML sanitizes active content and unmapped URLs, caches per instance, and bypasses cache for custom resources", () => {
	setup();
	let parseCalls = 0;
	const originalParse = window.DOMParser.prototype.parseFromString;
	window.DOMParser.prototype.parseFromString = function (...args) {
		parseCalls++;
		return originalParse.apply(this, args);
	};
	try {
		const resourceMap = {
			"https://example.com/mapped.png": "data:image/png;base64,BBBB",
		};
		const templatesA = Object.freeze({ resourceMap });
		const templatesB = Object.freeze({
			resourceMap: {
				"https://example.com/mapped.png": "data:image/png;base64,CCCC",
			},
		});
		const { cleanHTML: cleanA } = createComponents(templatesA);
		const { cleanHTML: cleanB } = createComponents(templatesB);
		const dirty =
			'<div onclick="evil()" onmouseover="x()"><script>alert(1)</script><img src="https://example.com/mapped.png"><img src="https://evil.example/unmapped.png"><a href="https://evil.example/link">x</a><a href="#local">ok</a></div>';

		const first = cleanA(dirty, templatesA.resourceMap);
		assert.equal(parseCalls, 1);
		assert.ok(!first.includes("<script"));
		assert.ok(!first.includes("onclick"));
		assert.ok(!first.includes("onmouseover"));
		assert.ok(first.includes('src="data:image/png;base64,BBBB"'));
		assert.ok(!first.includes("https://evil.example/unmapped.png"));
		assert.ok(!first.includes("https://evil.example/link"));
		assert.ok(first.includes('href="#local"'));

		// Cached call with same templates.resourceMap returns identical output without DOMParser
		const second = cleanA(dirty, templatesA.resourceMap);
		assert.equal(second, first);
		assert.equal(parseCalls, 1);

		// Passing a different resources object bypasses the default cache
		const custom = cleanA(dirty, {
			"https://example.com/mapped.png": "data:image/png;base64,DDDD",
		});
		assert.equal(parseCalls, 2);
		assert.ok(custom.includes('src="data:image/png;base64,DDDD"'));

		// Separate createComponents instance has its own isolated cache
		const otherInstance = cleanB(dirty, templatesB.resourceMap);
		assert.equal(parseCalls, 3);
		assert.ok(otherInstance.includes('src="data:image/png;base64,CCCC"'));
	} finally {
		window.DOMParser.prototype.parseFromString = originalParse;
	}
});
