(function() {
	// src/scripts/util.ts
	const all = (s, root = document) => [...root.querySelectorAll(s)];
	const one = (s, root = document) => root.querySelector(s);
	const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
	const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
	/** Choices carried in the address, such as /book-an-appointment/?clinic=yaba. The packed preview sets its own. */
	const query = () => new URLSearchParams(window.previewQuery ?? location.search);
	/** Shows messages beside their fields, links them for screen readers and moves focus to the first one. */
	function showErrors(form, errors) {
		all("[data-error]", form).forEach((p) => {
			const key = p.dataset.error;
			const field = one(`[name="${key}"]`, form);
			p.textContent = errors[key] ?? "";
			if (errors[key]) {
				field.setAttribute("aria-invalid", "true");
				field.setAttribute("aria-errormessage", p.id);
				field.setAttribute("aria-describedby", [field.dataset.hint, p.id].filter(Boolean).join(" "));
			} else {
				field.removeAttribute("aria-invalid");
				field.removeAttribute("aria-errormessage");
				if (field.dataset.hint) field.setAttribute("aria-describedby", field.dataset.hint);
				else field.removeAttribute("aria-describedby");
			}
		});
		const first = Object.keys(errors)[0];
		if (first) one(`[name="${first}"]`, form).focus();
		return !first;
	}
	/** Time in Lagos, whatever the visitor's own time zone. day: 0 = Monday. */
	function lagosNow() {
		const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
			timeZone: "Africa/Lagos",
			weekday: "short",
			hour: "numeric",
			minute: "numeric",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hourCycle: "h23"
		}).formatToParts(/* @__PURE__ */ new Date()).map((p) => [p.type, p.value]));
		return {
			day: [
				"Mon",
				"Tue",
				"Wed",
				"Thu",
				"Fri",
				"Sat",
				"Sun"
			].indexOf(parts.weekday),
			hour: Number(parts.hour) + Number(parts.minute) / 60,
			y: Number(parts.year),
			m: Number(parts.month),
			d: Number(parts.day)
		};
	}
	const DAYS = [
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday",
		"Sunday"
	];
	const clock = (h) => `${Math.floor(h)}:${h % 1 ? String(Math.round(h % 1 * 60)).padStart(2, "0") : "00"}`;
	/** "Open now, closes 20:00" or "Closed, opens Monday 8:00". */
	function openState(hours) {
		const { day, hour } = lagosNow();
		const today = hours[day];
		if (today && hour >= today[0] && hour < today[1]) return {
			open: true,
			text: `Open now, until ${clock(today[1])}`
		};
		if (today && hour < today[0]) return {
			open: false,
			text: `Closed now, opens today at ${clock(today[0])}`
		};
		for (let i = 1; i <= 7; i++) {
			const d = (day + i) % 7;
			const h = hours[d];
			if (h) return {
				open: false,
				text: `Closed now, opens ${i === 1 ? "tomorrow" : DAYS[d]} at ${clock(h[0])}`
			};
		}
		return {
			open: false,
			text: "Closed"
		};
	}
	// src/scripts/shell.ts
	/** Header and phone menu. Runs once per page load. */
	function initShell() {
		const head = one("[data-head]");
		const btn = one("[data-menu]");
		const wide = matchMedia("(min-width: 1080px)");
		const setMenu = (open) => {
			head.style.setProperty("--navtop", `${head.getBoundingClientRect().bottom}px`);
			btn.setAttribute("aria-expanded", String(open));
			one("[data-menu-label]", btn).textContent = open ? "Close" : "Menu";
			head.classList.toggle("open", open);
			document.documentElement.classList.toggle("menu-open", open);
		};
		btn.addEventListener("click", () => setMenu(btn.getAttribute("aria-expanded") !== "true"));
		head.addEventListener("click", (e) => {
			if (e.target.closest("a")) setMenu(false);
		});
		head.addEventListener("focusout", (e) => {
			if (e.relatedTarget && !head.contains(e.relatedTarget)) setMenu(false);
		});
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && head.classList.contains("open")) {
				setMenu(false);
				btn.focus();
			}
		});
		wide.addEventListener("change", () => setMenu(false));
		const stick = () => head.classList.toggle("stuck", scrollY > 40);
		addEventListener("scroll", stick, { passive: true });
		stick();
	}
	// src/scripts/book.ts
	const MONTHS = [
		"January",
		"February",
		"March",
		"April",
		"May",
		"June",
		"July",
		"August",
		"September",
		"October",
		"November",
		"December"
	];
	/** A small stable hash, so the same day and clinic always show the same "booked" times. */
	const hash = (s) => {
		let h = 0x811c9dc5;
		for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
		return (h >>> 0) / 0xffffffff;
	};
	function initBook(root) {
		const data = JSON.parse(root.dataset.book);
		const form = one("[data-book-form]", root);
		const steps = all("[data-step]", root);
		const dots = all("[data-step-dot]", root);
		const back = one("[data-back]", root);
		const next = one("[data-next]", root);
		const note = one("[data-book-note]", root);
		const done = one("[data-book-done]", root);
		const side = one("[data-side]", root);
		const c = {};
		let at = 0;
		const svc = () => data.services.find((s) => s.id === c.service);
		const clinic = () => data.clinics.find((x) => x.id === c.clinic);
		const doc = (id = c.specialist) => data.specialists.find((d) => d.id === id);
		const radios = (name) => all(`input[name="${name}"]`, form);
		const fits = (d) => (!c.service || d.services.includes(c.service)) && (!c.clinic || d.clinics.includes(c.clinic));
		/** The next 14 days in Lagos, starting tomorrow. */
		const { y, m, d: today } = lagosNow();
		const dates = Array.from({ length: 14 }, (_, i) => {
			const dt = new Date(Date.UTC(y, m - 1, today + 1 + i));
			return {
				key: dt.toISOString().slice(0, 10),
				day: (dt.getUTCDay() + 6) % 7,
				date: dt.getUTCDate(),
				month: dt.getUTCMonth()
			};
		});
		const label = (key) => {
			const x = dates.find((d) => d.key === key);
			return `${DAYS[x.day]} ${x.date} ${MONTHS[x.month]}`;
		};
		/** Open times for one date, with who would see you. */
		function slots(key) {
			const x = dates.find((d) => d.key === key);
			const cl = clinic();
			const h = cl.hours[x.day];
			if (!h) return [];
			const len = (svc()?.length ?? 30) / 60;
			const people = c.specialist && c.specialist !== "any" ? [doc()] : data.specialists.filter(fits);
			const out = [];
			for (let t = h[0]; t + len <= h[1]; t += .5) {
				const free = people.filter((p) => p.days.includes(x.day) && hash(`${key}${cl.id}${p.id}${t}`) > .45);
				if (!people.length && hash(`${key}${cl.id}${t}`) > .45) out.push({ time: t });
				else if (free.length) out.push({
					time: t,
					with: free[0].id
				});
			}
			return out;
		}
		const openDates = () => dates.filter((x) => slots(x.key).length);
		function drawDates() {
			const wrap = one("[data-dates]", root);
			const list = openDates();
			if (c.date && !list.some((x) => x.key === c.date)) {
				c.date = void 0;
				c.time = void 0;
			}
			wrap.replaceChildren(...list.map((x) => {
				const b = document.createElement("button");
				b.type = "button";
				b.className = "date";
				b.setAttribute("aria-pressed", String(x.key === c.date));
				b.innerHTML = `<span>${DAYS[x.day].slice(0, 3)}</span><b>${x.date}</b><span>${MONTHS[x.month].slice(0, 3)}</span>`;
				b.setAttribute("aria-label", label(x.key));
				b.addEventListener("click", () => {
					c.date = x.key;
					c.time = void 0;
					drawDates();
					drawSlots();
					summary();
				});
				return b;
			}));
			if (!list.length) wrap.textContent = "No open times in the next two weeks with this choice. Try another practitioner or clinic.";
			drawSlots();
		}
		function drawSlots() {
			const wrap = one("[data-slots]", root);
			const h = one("[data-slots-h]", root);
			if (!c.date) {
				h.textContent = "Choose a date to see times";
				wrap.replaceChildren();
				return;
			}
			const list = slots(c.date);
			h.textContent = `${list.length} times on ${label(c.date)}`;
			wrap.replaceChildren(...list.map((s, i) => {
				const lab = document.createElement("label");
				lab.className = "slot";
				const input = Object.assign(document.createElement("input"), {
					type: "radio",
					name: "time",
					value: String(s.time),
					checked: s.time === c.time
				});
				input.addEventListener("change", () => {
					c.time = s.time;
					c.with = s.with;
					summary();
				});
				const span = Object.assign(document.createElement("span"), { textContent: clock(s.time) });
				lab.append(input, span);
				if (!calm()) lab.animate([{
					opacity: 0,
					transform: "translateY(6px)"
				}, {
					opacity: 1,
					transform: "none"
				}], {
					duration: 300,
					delay: i * 18,
					fill: "backwards"
				});
				return lab;
			}));
		}
		/** Shows only the clinics and practitioners that fit earlier choices. */
		function filterOptions() {
			all("[data-for-clinic]", root).forEach((l) => {
				const ok = !c.service || data.clinics.find((x) => x.id === l.dataset.forClinic).services.includes(c.service);
				l.hidden = !ok;
				if (!ok && c.clinic === l.dataset.forClinic) c.clinic = void 0;
			});
			const hint = one("[data-clinic-hint]", root);
			const count = data.clinics.filter((x) => !c.service || x.services.includes(c.service)).length;
			hint.textContent = c.service ? `${count} of ${data.clinics.length} clinics offer ${svc().name.toLowerCase()}.` : "";
			all("[data-for-doc]", root).forEach((l) => {
				const d = doc(l.dataset.forDoc);
				l.hidden = !fits(d);
				one("[data-doc-days]", l).textContent = `Usually ${d.days.map((n) => DAYS[n].slice(0, 3)).join(", ")}`;
				if (l.hidden && c.specialist === d.id) c.specialist = void 0;
			});
			radios("service").forEach((r) => {
				r.checked = r.value === c.service;
			});
			radios("clinic").forEach((r) => {
				r.checked = r.value === c.clinic;
			});
			radios("specialist").forEach((r) => {
				r.checked = r.value === c.specialist;
			});
		}
		function summary() {
			const who = c.specialist === "any" ? c.with ? `${doc(c.with).name} (first available)` : "First available" : doc()?.name;
			const rows = [
				["Care", svc()?.name],
				["Clinic", clinic()?.name],
				["With", who],
				["When", c.date ? `${label(c.date)}${c.time !== void 0 ? `, ${clock(c.time)}` : ""}` : void 0]
			];
			side.replaceChildren(...rows.flatMap(([k, v]) => {
				const dt = Object.assign(document.createElement("dt"), { textContent: k });
				const dd = Object.assign(document.createElement("dd"), { textContent: v ?? "Not chosen yet" });
				if (!v) dd.className = "todo";
				return [dt, dd];
			}));
			return rows;
		}
		function review(target, edit) {
			const f = new FormData(form);
			const rows = [
				...summary().map(([k, v], i) => [
					k,
					v ?? "",
					Math.min(i, 3)
				]),
				[
					"Name",
					String(f.get("name") ?? ""),
					4
				],
				[
					"For",
					String(f.get("for")),
					4
				],
				[
					"Reminder",
					String(f.get("remind")),
					4
				],
				[
					"Language",
					`${f.get("lang")}${f.get("interpreter") ? ", with an interpreter" : ""}`,
					4
				]
			];
			if (clinic()) rows.splice(2, 0, [
				"Address",
				`${clinic().address} (placeholder)`,
				1
			]);
			target.replaceChildren(...rows.map(([k, v, step]) => {
				const div = document.createElement("div");
				div.append(Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v }));
				if (edit) {
					const b = Object.assign(document.createElement("button"), {
						type: "button",
						className: "change",
						textContent: "Change"
					});
					b.append(Object.assign(document.createElement("span"), {
						className: "sr",
						textContent: ` ${k.toLowerCase()}`
					}));
					b.addEventListener("click", () => go(step));
					div.append(b);
				}
				return div;
			}));
		}
		function go(n, focus = true) {
			at = n;
			steps.forEach((s, i) => {
				s.hidden = i !== n;
			});
			dots.forEach((d, i) => {
				d.classList.toggle("done", i < n);
				i === n ? d.setAttribute("aria-current", "step") : d.removeAttribute("aria-current");
			});
			back.hidden = n === 0;
			next.textContent = n === steps.length - 1 ? "Confirm demo booking" : "Continue";
			all("[data-step-error]", root).forEach((e) => {
				e.textContent = "";
			});
			if (n === 3) drawDates();
			if (n === 5) review(one("[data-review]", root), true);
			const step = steps[n];
			if (!calm()) step.animate([{
				opacity: 0,
				transform: "translateX(18px)"
			}, {
				opacity: 1,
				transform: "none"
			}], {
				duration: 380,
				easing: "cubic-bezier(.22,.7,.2,1)"
			});
			if (focus) {
				const legend = one("legend .h3", step);
				legend.setAttribute("tabindex", "-1");
				legend.focus({ preventScroll: true });
				const top = root.getBoundingClientRect().top;
				if (top < 0 || top > innerHeight / 2) root.scrollIntoView({
					behavior: calm() ? "instant" : "smooth",
					block: "start"
				});
			}
		}
		function check() {
			if (at === 0 && !c.service) return "Choose a type of care to continue.";
			if (at === 1 && !c.clinic) return "Choose a clinic to continue.";
			if (at === 2 && !c.specialist) return "Choose a practitioner, or First available.";
			if (at === 3 && (!c.date || c.time === void 0)) return c.date ? "Choose a time to continue." : "Choose a date, then a time.";
			if (at === 5 && !one("input[name=\"demo\"]", form).checked) return "Tick the box to confirm you understand this is a demo.";
			return "";
		}
		radios("service").forEach((r) => r.addEventListener("change", () => {
			c.service = r.value;
			filterOptions();
			summary();
		}));
		radios("clinic").forEach((r) => r.addEventListener("change", () => {
			c.clinic = r.value;
			filterOptions();
			summary();
		}));
		radios("specialist").forEach((r) => r.addEventListener("change", () => {
			c.specialist = r.value;
			c.with = void 0;
			summary();
		}));
		form.addEventListener("change", (e) => {
			if ([
				"service",
				"clinic",
				"specialist"
			].includes(e.target.name)) {
				c.date = void 0;
				c.time = void 0;
				summary();
			}
		});
		back.addEventListener("click", () => go(Math.max(0, at - 1)));
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			const msg = check();
			if (msg) {
				const err = one("[data-step-error]", steps[at]);
				err.textContent = msg;
				return;
			}
			if (at === 4) {
				const v = one("#b-name", form).value.trim();
				if (!showErrors(form, v ? /^[\p{L}][\p{L}'’ -]*$/u.test(v) ? {} : { name: "Use letters only, for example Ada." } : { name: "Enter a first name." })) return;
			}
			if (at < steps.length - 1) return go(at + 1);
			finish();
		});
		function finish() {
			review(one("[data-done-review]", root), false);
			const ref = `CW-DEMO-${Math.floor(1e3 + Math.random() * 9e3)}`;
			one("[data-done-h]", root).textContent = `Thank you, ${new FormData(form).get("name").trim()}. Demo reference ${ref}.`;
			form.hidden = true;
			one("[data-book-progress]", root).classList.add("all-done");
			dots.forEach((d) => {
				d.classList.add("done");
				d.removeAttribute("aria-current");
			});
			done.hidden = false;
			done.dataset.ref = ref;
			if (!calm()) done.animate([{
				opacity: 0,
				transform: "scale(.98)"
			}, {
				opacity: 1,
				transform: "none"
			}], {
				duration: 500,
				easing: "cubic-bezier(.22,.7,.2,1)"
			});
			one("[data-done-h]", root).focus();
		}
		/** A calendar file made in the browser. It holds the time, clinic and reference only. */
		one("[data-ics]", root).addEventListener("click", () => {
			const [yy, mm, dd] = c.date.split("-").map(Number);
			const start = new Date(Date.UTC(yy, mm - 1, dd, Math.floor(c.time) - 1, c.time % 1 * 60));
			const end = new Date(start.getTime() + svc().length * 6e4);
			const f = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
			const ics = [
				"BEGIN:VCALENDAR",
				"VERSION:2.0",
				"PRODID:-//Carewell demo//EN",
				"BEGIN:VEVENT",
				`UID:${done.dataset.ref}@carewell.example`,
				`DTSTAMP:${f(/* @__PURE__ */ new Date())}`,
				`DTSTART:${f(start)}`,
				`DTEND:${f(end)}`,
				`SUMMARY:Carewell demo appointment (not real)`,
				`LOCATION:${clinic().name}\\, ${clinic().address.replace(/,/g, "\\,")}`,
				`DESCRIPTION:Demo concept by Em & A Studios. This appointment does not exist. Reference ${done.dataset.ref}.`,
				"END:VEVENT",
				"END:VCALENDAR"
			].join("\r\n");
			const a = Object.assign(document.createElement("a"), {
				href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })),
				download: "carewell-demo-appointment.ics"
			});
			a.click();
			if (self !== top) one("[data-ics-note]", root).textContent = "If nothing downloaded, this preview has blocked it. On the published site the button saves a calendar file.";
			setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
		});
		one("[data-again]", root).addEventListener("click", () => {
			form.reset();
			Object.keys(c).forEach((k) => delete c[k]);
			done.hidden = true;
			form.hidden = false;
			one("[data-book-progress]", root).classList.remove("all-done");
			filterOptions();
			summary();
			go(0);
		});
		const q = query();
		const wantDoc = doc(q.get("specialist") ?? "");
		const wantSvc = data.services.find((s) => s.id === q.get("service"));
		const wantClinic = data.clinics.find((x) => x.id === q.get("clinic"));
		if (wantDoc) {
			c.specialist = wantDoc.id;
			c.service = wantSvc && wantDoc.services.includes(wantSvc.id) ? wantSvc.id : wantDoc.services[0];
			c.clinic = wantDoc.clinics[0];
		} else {
			if (wantSvc) c.service = wantSvc.id;
			if (wantClinic && (!c.service || wantClinic.services.includes(c.service))) c.clinic = wantClinic.id;
		}
		filterOptions();
		summary();
		const first = !c.service ? 0 : !c.clinic ? 1 : !c.specialist ? 2 : 3;
		if (first) note.textContent = `We have filled in ${[
			svc() && svc().name,
			clinic()?.name,
			doc()?.name
		].filter(Boolean).join(", ")} from the page you came from. You can go back and change anything.`;
		go(first, false);
	}
	// src/scripts/page.ts
	/** Reveals what is still below the screen as it scrolls into view. */
	function reveal(els) {
		if (calm() || !("IntersectionObserver" in window)) return;
		const io = new IntersectionObserver((entries) => entries.forEach((e) => {
			if (!e.isIntersecting) return;
			e.target.classList.remove("wait");
			io.unobserve(e.target);
		}), { rootMargin: "0px 0px -8% 0px" });
		els.forEach((el) => {
			if (el.getBoundingClientRect().top > innerHeight * .92) {
				el.classList.add("wait");
				io.observe(el);
			}
		});
	}
	/** "Open now" notes, in Lagos time. */
	function openNow() {
		all("[data-now]").forEach((el) => {
			const s = openState(JSON.parse(el.dataset.now));
			el.textContent = s.text;
			el.dataset.state = s.open ? "open" : "closed";
		});
	}
	/** Specialists: two sets of chips, by service and by clinic. */
	function initFilter(root) {
		const items = all("[data-kind]", root);
		const status = one("[data-filter-status]", root);
		const empty = one("[data-filter-empty]", root);
		const run = () => {
			const picks = all(".chips input:checked", root).map((r) => r.value).filter(Boolean);
			let shown = 0;
			items.forEach((el) => {
				const kinds = el.dataset.kind.split(" ");
				const on = picks.every((p) => kinds.includes(p));
				el.hidden = !on;
				if (!on) return;
				shown++;
				el.classList.remove("wait");
				if (!calm()) el.animate([{
					opacity: 0,
					transform: "translateY(14px)"
				}, {
					opacity: 1,
					transform: "none"
				}], {
					duration: 420,
					delay: shown * 45,
					fill: "backwards",
					easing: "cubic-bezier(.22,.7,.2,1)"
				});
			});
			status.textContent = `${shown} specialist${shown === 1 ? "" : "s"} shown`;
			empty.hidden = shown > 0;
		};
		all(".chips input", root).forEach((r) => r.addEventListener("change", run));
	}
	/** Locations: one clinic at a time, chosen on the map, the buttons or the address hash. */
	function initLocations(root) {
		const cards = all("[data-clinic]", root);
		const pins = all("[data-pin]", root);
		one("[data-loc-tabs]", root).hidden = false;
		root.classList.add("one");
		const pick = (id, focus = false) => {
			cards.forEach((c) => {
				const on = c.dataset.clinic === id;
				c.hidden = !on;
				if (on) {
					c.classList.remove("wait");
					if (!calm()) c.animate([{
						opacity: 0,
						transform: "translateY(12px)"
					}, {
						opacity: 1,
						transform: "none"
					}], {
						duration: 450,
						easing: "cubic-bezier(.22,.7,.2,1)"
					});
					if (focus) one("h2", c).setAttribute("tabindex", "-1");
				}
			});
			pins.forEach((p) => p.setAttribute("aria-pressed", String(p.dataset.pin === id)));
			if (focus && innerWidth < 960) one(`[data-clinic="${id}"]`, root).scrollIntoView({
				behavior: calm() ? "instant" : "smooth",
				block: "start"
			});
		};
		pins.forEach((p) => p.addEventListener("click", () => pick(p.dataset.pin, true)));
		const fromHash = () => {
			const h = location.hash.slice(1);
			const id = h.includes("--") ? h.split("--")[1] : h;
			return cards.some((c) => c.dataset.clinic === id) ? id : "";
		};
		pick(fromHash() || cards[0].dataset.clinic);
		addEventListener("hashchange", () => {
			const id = fromHash();
			if (id) pick(id);
		});
	}
	/** Contact form: checks what was typed, then shows an ending. It never sends anything. */
	function initDemoForm(form) {
		const done = one("[data-done]", form.parentElement);
		all("[aria-describedby]", form).forEach((f) => {
			f.dataset.hint = f.getAttribute("aria-describedby");
		});
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			const errors = {};
			all("[required]", form).forEach((f) => {
				const v = f.value.trim();
				if (f.type === "email") {
					if (!emailOk(v)) errors[f.name] = "Enter an email address in the form name@example.com.";
				} else if (!v) errors[f.name] = f.tagName === "SELECT" ? "Choose a topic." : `Enter your ${f.name === "name" ? "name" : "message"}.`;
			});
			if (!showErrors(form, errors)) return;
			form.reset();
			form.hidden = true;
			done.hidden = false;
			one("h2", done).focus();
		});
		one("[data-restart]", done).addEventListener("click", () => {
			done.hidden = true;
			form.hidden = false;
			one("input", form).focus();
		});
	}
	/** Everything that depends on the current page's content. */
	function initPage() {
		reveal(all("[data-reveal]"));
		openNow();
		all("[data-filter]").forEach(initFilter);
		all("[data-locations]").forEach(initLocations);
		all("[data-demo-form]").forEach(initDemoForm);
		all("[data-book]").forEach(initBook);
		all(".pin").forEach((p, i) => p.style.setProperty("--d", String(i)));
	}
	// src/scripts/assistant.ts
	const START = [
		"How do I book?",
		"Which clinic is open now?",
		"What services do you offer?",
		"Is Carewell real?"
	];
	const SERVICE_HINTS = {
		gp: /\b(family doctor|gp|general practi\w*|doctor visit|check ?up|consult\w*)\b/,
		children: /\b(child(ren)?|kids?|son|daughter|teen\w*|paediatric\w*|pediatric\w*)\b/,
		newborn: /\b(newborn|baby|babies|infant|weigh(ing)?)\b/,
		antenatal: /\b(antenatal|pregnan\w*|prenatal|women'?s health|womens health|female health|midwi\w*)\b/,
		checks: /\b(health checks?|blood pressure|screening|bp|routine check|weight)\b/,
		vaccines: /\b(vaccin\w*|jabs?|immuni[sz]\w*|shots?)\b/,
		reviews: /\b(long[- ]term|ongoing|chronic|review|diabet\w*|hypertension)\b/,
		pharmacy: /\b(pharmac\w*|medicines?|medication|prescriptions?|drugs?|pills?)\b/
	};
	const CLINIC_HINTS = {
		yaba: /\b(yaba|mainland)\b/,
		lekki: /\b(lekki|island|ajah|vi)\b/,
		wuse: /\b(wuse|abuja|fct)\b/,
		bodija: /\b(bodija|ibadan|oyo)\b/,
		gra: /\b(gra|port harcourt|ph|rivers)\b/
	};
	const has = (q, re) => re.test(q);
	const list = (xs) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
	const clean = (s) => ` ${s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9'?\s-]/g, " ").replace(/\s+/g, " ")} `;
	const short = (n) => n.replace("Carewell ", "");
	const hrs = (h) => h ? `${clock(h[0])} to ${clock(h[1])}` : "closed";
	function answer(raw, f, memory) {
		const q = clean(raw);
		const reply = (text, more = {}) => ({
			text,
			next: START,
			...more,
			memory: {
				...memory,
				...more.memory
			}
		});
		if (has(q, /\b(emergenc\w*|urgent|can'?t breathe|cannot breathe|not breathing|unconscious|collaps\w*|seizure|bleeding (a lot|heavily)|heavy bleeding|chest pain|stroke|overdose|poison\w*|suicid\w*|kill myself|self[- ]harm|end my life|accident|dying)\b/)) return reply("If this is an emergency, please call 112 now or go to the nearest hospital emergency department. I am a demo assistant for a fictional clinic, so nobody here can see or help you.", { next: ["Is Carewell real?", "How do I book?"] });
		if (has(q, /\b(symptoms?|pain(ful)?|hurts?|aches?|fever|temperature|cough\w*|rash|vomit\w*|diarrh\w*|dizz\w*|headaches?|migraine|bleed\w*|infection|diagnos\w*|sick|ill(ness)?|swollen|lump|dose|dosage|side effects?|should i take|what should i take|is it serious|malaria|typhoid)\b/)) return reply("I cannot give medical advice, and please do not share health details here. A clinician can talk it through with you in private. If you are worried right now, call 112 or contact a real healthcare provider. In this demo, a family doctor visit is the usual starting point.", {
			links: [{
				key: "book-svc:gp",
				label: "See how booking works"
			}, { key: "privacy" }],
			next: ["How do I book?", "Which clinic is open now?"]
		});
		if (has(q, /^ (hi|hello|hey|good (morning|afternoon|evening)|howdy|greetings)\b/) && q.trim().split(" ").length < 5) return reply("Hello. I can help with booking, clinic locations, opening hours, services and the specialists. What would you like to know?");
		if (has(q, /\b(thanks?|thank you|cheers|great|perfect|ok(ay)?|cool)\b/) && q.trim().split(" ").length < 5) return reply("You are welcome. Ask me anything else about Carewell.");
		if (has(q, /\b(are you (an? )?(ai|bot|robot|human|real person|chatgpt|claude)|what are you|who are you|ai)\b/)) return reply("I am a scripted demo assistant. I answer from this site’s placeholder content, I cannot give medical advice, and nothing you type leaves your browser.");
		if (has(q, /\b(real|legit|fake|exist|demo|genuine|scam|actual(ly)?)\b/)) return reply("Carewell is not real. It is a demo concept by Em & A Studios: the clinics, practitioners, addresses and reviews are all placeholders, and it is not accepting patients.", { links: [{ key: "about" }] });
		const clinic = f.clinics.find((c) => CLINIC_HINTS[c.id].test(q)) ?? (has(q, /\b(it|there|that clinic|this clinic)\b/) ? f.clinics.find((c) => c.id === memory.clinic) : void 0);
		const lagos = has(q, /\blagos\b/) && !clinic;
		const doc = f.specialists.find((d) => q.includes(d.name.toLowerCase().replace("dr ", " ")) || q.includes(` ${d.name.split(" ").at(-2).toLowerCase()} `) || q.includes(` ${d.name.split(" ").at(-1).toLowerCase()} `));
		const service = f.services.find((s) => q.includes(s.name.toLowerCase())) ?? f.services.find((s) => SERVICE_HINTS[s.id].test(q));
		if (has(q, /\b(cancel\w*|reschedul\w*|change (my|the) (appointment|booking|time)|move my)\b/)) return reply("In this demo nothing is booked, so there is nothing to cancel. A real clinic would let you change or cancel from the link in your reminder, or by phone at least a day ahead.", { links: [{ key: "faqs" }] });
		if (has(q, /\b(open|close[sd]?|closing|hours?|times?|when|today|tomorrow|weekend|saturday|sunday)\b/) && !has(q, /\bbook\w*\b/)) {
			if (clinic) {
				const s = openState(clinic.hours);
				return reply(`${clinic.name}: ${s.text.toLowerCase().replace(/^./, (c) => c.toUpperCase())} (Lagos time). Weekdays ${hrs(clinic.hours[0])}, Saturday ${hrs(clinic.hours[5])}, Sunday ${hrs(clinic.hours[6])}. These are placeholder hours.`, {
					links: [{ key: `clinic:${clinic.id}` }, { key: `book-clinic:${clinic.id}` }],
					memory: { clinic: clinic.id },
					next: [`Where is ${short(clinic.name)}?`, "What services do you offer?"]
				});
			}
			const open = f.clinics.filter((c) => openState(c.hours).open);
			const sun = f.clinics.filter((c) => c.hours[6]);
			return reply(`${open.length ? `Open right now: ${list(open.map((c) => short(c.name)))}.` : "All clinics are closed right now."} On weekdays clinics open at 8:00 and close between 18:00 and 20:00. Saturday mornings are open everywhere, and ${list(sun.map((c) => short(c.name)))} also opens on Sunday afternoons. All hours are placeholders.`, {
				links: [{ key: "hours" }],
				next: ["When is Yaba open?", "Where are your clinics?"]
			});
		}
		if (has(q, /\b(where|address|location|locations|directions|near(est)?|close to|find|map|clinics?|branch\w*)\b/) || lagos) {
			if (clinic) return reply(`${clinic.name} is in ${clinic.area}, at ${clinic.address} (a placeholder address). ${clinic.travel}`, {
				links: [{ key: `clinic:${clinic.id}` }, { key: `book-clinic:${clinic.id}` }],
				memory: { clinic: clinic.id },
				next: [`When is ${short(clinic.name)} open?`, "Is there step-free access?"]
			});
			const pool = lagos ? f.clinics.filter((c) => c.city === "Lagos") : f.clinics;
			return reply(`${lagos ? "In Lagos there are two clinics" : "There are five clinics"}: ${list(pool.map((c) => `${short(c.name)} (${c.area})`))}. All addresses are placeholders.`, {
				links: [{ key: "locations" }],
				next: ["Which clinic is open now?", "How do I book?"]
			});
		}
		if (has(q, /\b(cost|price|prices|how much|fees?|pay|paying|payment|hmo|insurance|cash|card|transfer|naira)\b/)) return reply("Prices are not set for this demo. A real clinic would list its fees and the HMOs it works with. You would bring your HMO card, and the front desk checks your cover. Card, transfer or cash would be accepted at the clinic.", { links: [{ key: "paying" }] });
		if (has(q, /\b(bring|prepare|what do i need|documents?|id card|arrive|early|late)\b/)) return reply("Arrive about ten minutes early. Bring a form of ID (or a birth certificate for a child’s first visit), your HMO card if you have one, any record cards such as a vaccination card, and a list of your questions.", { links: [{ key: "before" }] });
		if (has(q, /\b(languages?|interpret\w*|hausa|igbo|yoruba|pidgin|translat\w*)\b/)) return reply("The team speaks English, Hausa, Igbo, Yoruba and Nigerian Pidgin between them. You can ask for an interpreter when you book, and choose your preferred language in the form.", { links: [{ key: "access" }, { key: "book" }] });
		if (has(q, /\b(wheelchair|step[- ]free|accessib\w*|disab\w*|ramp|lift|elevator|parking|park|quiet)\b/)) {
			if (clinic) return reply(`At ${clinic.name}: ${list(clinic.access.map((a) => a.charAt(0).toLowerCase() + a.slice(1)))}. These are placeholder details.`, {
				links: [{ key: `clinic:${clinic.id}` }],
				memory: { clinic: clinic.id }
			});
			return reply("Yaba, Lekki, Wuse and GRA have step-free entrances, and Bodija is on the ground floor. Quiet waiting rooms are available on request. These details are placeholders.", { links: [{ key: "access" }, { key: "locations" }] });
		}
		if (has(q, /\b(privacy|private|data|personal information|records?|confidential\w*|store|stored|tracking)\b/)) return reply("This demo never asks for symptoms or medical history. The booking and contact forms send and store nothing, the map loads nothing from map services, and this chat forgets everything when you leave the page.", { links: [{ key: "privacy" }] });
		if (has(q, /\b(contact|phone|call|email|number|reach|speak to someone|whatsapp)\b/)) {
			if (clinic) return reply(`${clinic.name}’s placeholder number is ${clinic.phone}.`, {
				links: [{ key: `clinic:${clinic.id}` }],
				memory: { clinic: clinic.id }
			});
			return reply("The general line is +234 000 000 0000 and the email is hello@carewell.example. Both are placeholders. Please never send health details by email.", { links: [{ key: "contact" }] });
		}
		if (doc) {
			const where = doc.clinics.map((id) => short(f.clinics.find((c) => c.id === id).name));
			return reply(`${doc.name} is a fictional ${doc.role.toLowerCase()} at ${list(where)}, usually there on ${list(doc.days.map((d) => DAYS[d]))}. Languages: ${list(doc.languages)}.`, {
				links: [{ key: `doc:${doc.id}` }, { key: `book-doc:${doc.id}` }],
				memory: { specialist: doc.id },
				next: ["Who are the specialists?", "How do I book?"]
			});
		}
		if (has(q, /\b(female|woman|women|lady|male|man)\b.*\b(doctor|practitioner|clinician)\b/)) return reply("Yes, you can ask for a female practitioner and the team will do its best where one is available. In this demo, Dr Adaeze Nwankwo, Dr Ifeoma Eze, Dr Zainab Bello and Dr Funmilayo Akinola are fictional female doctors.", { links: [{ key: "team" }] });
		if (has(q, /\b(doctors?|specialists?|team|staff|nurses?|practitioners?|who will i see|physicians?)\b/) && !service) return reply(`There are ${f.specialists.length} fictional practitioners: ${list(f.specialists.map((d) => `${d.name} (${d.role.toLowerCase()})`))}. You can choose one when you book, or take the first available.`, {
			links: [{ key: "team" }],
			next: ["Tell me about Dr Ifeoma Eze", "How do I book?"]
		});
		if (service) {
			const at = f.clinics.filter((c) => c.services.includes(service.id)).map((c) => short(c.name));
			return reply(`${service.name}: ${service.short} ${service.who} About ${service.length} minutes, at ${list(at)}. This is general placeholder information, not medical advice.`, {
				links: [{ key: `svc:${service.id}` }, { key: `book-svc:${service.id}` }],
				memory: { service: service.id },
				next: ["How do I book?", "Where are your clinics?"]
			});
		}
		if (has(q, /\b(book\w*|appointments?|schedule|reserve|see a doctor|visit)\b/)) return reply("Booking takes six short steps: the type of care, a clinic, a practitioner (or first available), a date and time, a first name and a reminder choice, then a review. The demo never asks about symptoms, and nothing is sent or saved.", {
			links: clinic ? [{ key: `book-clinic:${clinic.id}` }] : [{ key: "book" }],
			next: ["What services do you offer?", "Which clinic is open now?"]
		});
		if (has(q, /\b(services?|offer|treat\w*|what do you do|care)\b/)) return reply(`Carewell offers ${f.services.length} types of appointment: ${list(f.services.map((s) => s.name.toLowerCase()))}.`, {
			links: [{ key: "services" }],
			next: ["Tell me about vaccinations", "Do you see children?"]
		});
		if (has(q, /\b(child(ren)?|kids?|under 16|minor)\b/)) return reply("Yes. Children and teenagers are seen with a parent or guardian, and you can choose “My child” when you book.", { links: [{ key: "book-svc:children" }] });
		return reply("I am not sure about that one. I can help with booking, clinic locations and hours, services, the specialists, paying, privacy and access. I cannot give medical advice.", { links: [{ key: "faqs" }, { key: "contact" }] });
	}
	// src/scripts/chat.ts
	const hello = "Hello. I can help with booking, clinic hours and locations, services and the specialists. Please do not share health details, and in an emergency call 112.";
	/**
	* Chat panel, on every page. The conversation lives in this page's memory only and is never stored,
	* because people may type something personal even when asked not to.
	*/
	function initChat() {
		const root = one("[data-chat]");
		const get = (name) => one(`[data-chat-${name}]`, root);
		const panel = get("panel");
		const opener = get("open");
		const log = get("log");
		const quick = get("quick");
		const form = get("form");
		const input = one("input", form);
		const parts = get("parts").content;
		const facts = JSON.parse(root.dataset.facts);
		let memory = {};
		let next = START;
		let wait = 0;
		const link = ({ key, label }) => {
			const a = parts.querySelector(`[data-link="${key}"]`)?.cloneNode(true);
			if (!a) return;
			if (label) a.textContent = label;
			a.addEventListener("click", () => {
				if (innerWidth < 900 || a.getAttribute("href").includes("book")) toggle(false, false);
			});
			return a;
		};
		const draw = (line) => {
			const div = Object.assign(document.createElement("div"), { className: line.me ? "msg me" : "msg" });
			const p = document.createElement("p");
			p.append(Object.assign(document.createElement("span"), {
				className: "sr",
				textContent: line.me ? "You: " : "Assistant: "
			}), line.text);
			div.append(p);
			if (line.links?.length) {
				const row = Object.assign(document.createElement("div"), { className: "msg-links" });
				row.append(...line.links.map(link).filter((a) => !!a));
				div.append(row);
			}
			log.append(div);
			return div;
		};
		const drawQuick = () => quick.replaceChildren(...next.slice(0, 4).map((text) => {
			const b = Object.assign(document.createElement("button"), {
				type: "button",
				textContent: text
			});
			b.addEventListener("click", () => {
				ask(text);
				(matchMedia("(pointer: coarse)").matches ? log : input).focus({ preventScroll: true });
			});
			return b;
		}));
		const fresh = () => {
			memory = {};
			next = START;
			log.replaceChildren();
			draw({ text: hello });
			drawQuick();
		};
		function toggle(open, focus = true) {
			panel.hidden = !open;
			root.classList.toggle("is-open", open);
			opener.setAttribute("aria-expanded", String(open));
			if (open) log.scrollTop = log.scrollHeight;
			if (focus) (open ? input : opener).focus({ preventScroll: true });
		}
		function ask(text) {
			if (wait) return;
			const r = answer(text, facts, memory);
			memory = r.memory;
			next = r.next;
			draw({
				me: true,
				text
			});
			log.classList.add("typing");
			log.scrollTop = log.scrollHeight;
			wait = setTimeout(() => {
				wait = 0;
				log.classList.remove("typing");
				const div = draw(r);
				drawQuick();
				log.scrollTop = Math.min(log.scrollHeight, div.offsetTop - log.offsetTop - 64);
			}, calm() ? 0 : 450);
		}
		opener.addEventListener("click", () => toggle(true));
		get("close").addEventListener("click", () => toggle(false));
		get("reset").addEventListener("click", () => {
			clearTimeout(wait);
			wait = 0;
			log.classList.remove("typing");
			fresh();
			input.focus({ preventScroll: true });
		});
		document.addEventListener("keydown", (e) => {
			if (e.key !== "Escape" || panel.hidden || !(panel.contains(document.activeElement) || document.activeElement === document.body)) return;
			e.stopPropagation();
			toggle(false);
		}, true);
		form.addEventListener("submit", (e) => {
			e.preventDefault();
			const text = input.value.trim();
			if (!text || wait) return;
			input.value = "";
			ask(text);
		});
		fresh();
	}
	// ../../out/tmp/live.ts
	initShell();
	initPage();
	initChat();
})();
