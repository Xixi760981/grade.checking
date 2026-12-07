(function () {
  "use strict";

  const SESSION_KEY = "gradebook.student.v1";
  const PASS_SCORE = 60;
  const CREDIT_MIN = 6;
  const GPA_MIN = 3;
  const DEFAULT_NOTES =
    "成绩栏目：红色不及格　学分栏目：橙色警告　绩点栏目：黄色警告";

  const resultMain = document.getElementById("result-main");
  const emptyState = document.getElementById("empty-state");
  const emptyMessage = document.getElementById("empty-message");
  const loadingState = document.getElementById("loading-state");
  const statusCard = document.getElementById("status-card");
  const confettiCanvas = document.getElementById("confetti");
  const table = document.getElementById("grade-table");
  const sourceNote = document.getElementById("source-note");
  const printButton = document.getElementById("print-button");
  const logoutButton = document.getElementById("logout-button");
  const logoutLink = document.getElementById("logout-link");

  let expiryTimer = 0;
  let confettiStarted = false;
  let currentSession = null;

  function normalizeRecord(record) {
    if (!record || typeof record !== "object") {
      return null;
    }
    if (
      typeof record.code !== "string" ||
      typeof record.name !== "string" ||
      !Array.isArray(record.scores) ||
      record.scores.length === 0
    ) {
      return null;
    }
    for (const score of record.scores) {
      if (
        !score ||
        typeof score.label !== "string" ||
        !Number.isFinite(Number(score.value))
      ) {
        return null;
      }
    }
    if (
      !Number.isFinite(Number(record.credit)) ||
      !Number.isFinite(Number(record.gpa))
    ) {
      return null;
    }
    return {
      ...record,
      school:
        typeof record.school === "string" && record.school
          ? record.school
          : "西南石油大学南充校区",
      notes: typeof record.notes === "string" ? record.notes : DEFAULT_NOTES,
    };
  }

  function readSession() {
    let raw;
    try {
      raw = window.sessionStorage.getItem(SESSION_KEY);
    } catch (error) {
      return { status: "unavailable" };
    }
    if (!raw) {
      return { status: "missing" };
    }

    let session;
    try {
      session = JSON.parse(raw);
    } catch (error) {
      clearSession();
      return { status: "missing" };
    }

    if (!session || session.v !== 1) {
      clearSession();
      return { status: "missing" };
    }

    const record = normalizeRecord(session.record);
    if (!record) {
      clearSession();
      return { status: "missing" };
    }

    if (
      !Number.isFinite(Number(session.expiresAt)) ||
      Number(session.expiresAt) <= Date.now()
    ) {
      clearSession();
      return { status: "expired" };
    }

    return { status: "ok", session: { ...session, record } };
  }

  function clearSession() {
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch (error) {
      /* Storage can be unavailable in restricted browsers. */
    }
  }

  function formatScore(value) {
    const number = Number(value);
    return Number.isFinite(number) ? String(number) : "—";
  }

  function formatGpa(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(1) : "—";
  }

  function makeCell(text, className) {
    const cell = document.createElement("td");
    cell.textContent = text;
    if (className) {
      cell.classList.add(className);
    }
    return cell;
  }

  function renderTable(record) {
    if (!table) {
      return;
    }
    const thead = table.querySelector("thead");
    const tbody = table.querySelector("tbody");
    if (!thead || !tbody) {
      return;
    }

    const headerRow = document.createElement("tr");
    const headers = [
      "编码",
      "姓名",
      ...record.scores.map((score) => score.label),
      "学分",
      "绩点",
    ];
    for (const header of headers) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = header;
      headerRow.appendChild(th);
    }

    const bodyRow = document.createElement("tr");
    bodyRow.appendChild(makeCell(record.code));
    bodyRow.appendChild(makeCell(record.name));

    for (const score of record.scores) {
      const value = Number(score.value);
      const cell = makeCell(formatScore(score.value));
      if (value < PASS_SCORE) {
        cell.classList.add("is-fail");
        cell.title = "未达到 60 分";
        cell.setAttribute("aria-label", `${score.label} ${formatScore(score.value)} 分，未及格`);
      }
      bodyRow.appendChild(cell);
    }

    const credit = Number(record.credit);
    const creditCell = makeCell(String(record.credit));
    if (credit < CREDIT_MIN) {
      creditCell.classList.add("is-credit-warn");
      creditCell.title = "学分低于预警线";
      creditCell.setAttribute("aria-label", `学分 ${record.credit}，低于预警线 ${CREDIT_MIN}`);
    }
    bodyRow.appendChild(creditCell);

    const gpa = Number(record.gpa);
    const gpaCell = makeCell(formatGpa(record.gpa));
    if (gpa < GPA_MIN) {
      gpaCell.classList.add("is-gpa-warn");
      gpaCell.title = "绩点低于预警线";
      gpaCell.setAttribute("aria-label", `绩点 ${formatGpa(record.gpa)}，低于预警线 ${GPA_MIN.toFixed(1)}`);
    }
    bodyRow.appendChild(gpaCell);

    thead.replaceChildren(headerRow);
    tbody.replaceChildren(bodyRow);
  }

  function addInsight(list, tone, icon, text) {
    const item = document.createElement("li");
    item.className = `insight-item insight-item--${tone}`;
    const iconNode = document.createElement("span");
    iconNode.className = "insight-item__icon";
    iconNode.setAttribute("aria-hidden", "true");
    iconNode.textContent = icon;
    const textNode = document.createElement("span");
    textNode.textContent = text;
    item.append(iconNode, textNode);
    list.appendChild(item);
  }

  function renderInsights(record, failures, creditWarn, gpaWarn, success) {
    const list = document.getElementById("insight-list");
    if (!list) {
      return;
    }
    list.replaceChildren();

    if (failures.length === 0) {
      addInsight(list, "ok", "✓", `全部 ${record.scores.length} 门科目均达到 60 分。`);
    } else {
      for (const failure of failures) {
        const gap = PASS_SCORE - Number(failure.value);
        addInsight(
          list,
          "fail",
          "!",
          `${failure.label} ${formatScore(failure.value)} 分，距离及格线还差 ${gap} 分。`,
        );
      }
    }

    if (creditWarn) {
      addInsight(
        list,
        "warn",
        "!",
        `学分 ${record.credit}，低于预警线 ${CREDIT_MIN}。`,
      );
    } else {
      addInsight(
        list,
        "ok",
        "✓",
        `学分 ${record.credit}，未触发预警（预警线 ${CREDIT_MIN}）。`,
      );
    }

    if (gpaWarn) {
      addInsight(
        list,
        "warn",
        "!",
        `绩点 ${formatGpa(record.gpa)}，低于预警线 ${GPA_MIN.toFixed(1)}。`,
      );
    } else {
      addInsight(
        list,
        "ok",
        "✓",
        `绩点 ${formatGpa(record.gpa)}，未触发预警（预警线 ${GPA_MIN.toFixed(1)}）。`,
      );
    }

    if (success) {
      addInsight(list, "ok", "✓", "所有预警项均已通过，请继续保持。");
    } else if (failures.length > 0) {
      addInsight(
        list,
        "ok",
        "→",
        "建议优先补强未及格科目，并及时关注学分与绩点预警。",
      );
    } else {
      addInsight(
        list,
        "ok",
        "→",
        "建议关注学分与绩点预警，及时调整学习安排。",
      );
    }
  }

  function addStatusTag(text, tone) {
    const tag = document.createElement("span");
    tag.className = `status-tag${tone ? ` status-tag--${tone}` : ""}`;
    tag.textContent = text;
    document.getElementById("status-tags").appendChild(tag);
  }

  function renderStatus(record, failures, creditWarn, gpaWarn, success) {
    const tags = document.getElementById("status-tags");
    const kicker = document.getElementById("status-kicker");
    const title = document.getElementById("status-title");
    const message = document.getElementById("status-message");
    const footnote = document.getElementById("status-footnote");
    const watermark = document.getElementById("status-watermark");

    if (!tags || !kicker || !title || !message || !footnote || !watermark) {
      return;
    }

    tags.replaceChildren();
    statusCard.dataset.status = success ? "success" : "support";

    if (success) {
      kicker.textContent = "ALL CLEAR · 全部通过";
      title.textContent = "恭喜你";
      message.textContent =
        "全部科目及格，学分与绩点均无预警。请继续保持这份认真与热爱。";
      footnote.textContent = "请继续保持这份认真与热爱。";
      watermark.textContent = "A+";
      addStatusTag("全部及格");
      addStatusTag("学分正常");
      addStatusTag("绩点正常");
      return;
    }

    kicker.textContent = "KEEP GOING · 继续前行";
    title.textContent = "需要继续加油";
    if (failures.length > 0) {
      message.textContent = `还有 ${failures.length} 门课程未达到 60 分。把薄弱环节补起来，下一次一定会更好。`;
    } else if (creditWarn && gpaWarn) {
      message.textContent =
        "本学期学分与绩点出现预警，调整节奏、及时补强，下一次一定会更好。";
    } else if (creditWarn) {
      message.textContent =
        "本学期学分出现预警，请关注课程安排，及时补强，下一次一定会更好。";
    } else {
      message.textContent =
        "本学期绩点出现预警，别灰心，调整方法，下一次一定会更好。";
    }
    footnote.textContent = "每一次努力，都算数。";
    watermark.textContent = "UP";

    for (const failure of failures) {
      addStatusTag(
        `${failure.label} ${formatScore(failure.value)} · 未及格`,
        "fail",
      );
    }
    if (creditWarn) {
      addStatusTag(`学分 ${record.credit} · 预警`, "warn");
    }
    if (gpaWarn) {
      addStatusTag(`绩点 ${formatGpa(record.gpa)} · 预警`, "warn");
    }
  }

  function renderStat(id, value, warn) {
    const node = document.getElementById(id);
    if (node) {
      node.textContent = value;
    }
    if (warn) {
      const card = node ? node.closest(".stat") : null;
      if (card) {
        card.classList.add("is-warn");
      }
    }
  }

  function renderRecord(record) {
    const failures = record.scores.filter(
      (score) => Number(score.value) < PASS_SCORE,
    );
    const passCount = record.scores.length - failures.length;
    const creditWarn = Number(record.credit) < CREDIT_MIN;
    const gpaWarn = Number(record.gpa) < GPA_MIN;
    const success = failures.length === 0 && !creditWarn && !gpaWarn;

    for (const card of document.querySelectorAll(".stat.is-warn")) {
      card.classList.remove("is-warn");
    }

    document.getElementById("student-name").textContent = record.name;
    document.getElementById("student-code").textContent = record.code;
    document.getElementById("student-school").textContent = record.school;

    renderStatus(record, failures, creditWarn, gpaWarn, success);
    renderStat("stat-subjects", record.scores.length, false);
    renderStat("stat-pass", `${passCount}/${record.scores.length}`, false);
    renderStat("stat-credit", String(record.credit), creditWarn);
    renderStat("stat-gpa", formatGpa(record.gpa), gpaWarn);

    renderTable(record);
    renderInsights(record, failures, creditWarn, gpaWarn, success);

    if (sourceNote) {
      sourceNote.textContent = record.notes || DEFAULT_NOTES;
    }

    document.title = `${record.name} · 成绩单 · 西南石油大学南充校区`;

    loadingState.hidden = true;
    emptyState.hidden = true;
    resultMain.hidden = false;

    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        if (success) {
          startConfetti();
        }
      }, 120);
    });
  }

  function showEmpty(message) {
    if (loadingState) {
      loadingState.hidden = true;
    }
    if (resultMain) {
      resultMain.hidden = true;
    }
    if (emptyState) {
      emptyState.hidden = false;
    }
    if (emptyMessage) {
      emptyMessage.textContent = message;
    }
    document.title = "成绩单 · 西南石油大学南充校区";
  }

  function lock(message) {
    clearSession();
    currentSession = null;
    if (expiryTimer) {
      window.clearTimeout(expiryTimer);
      expiryTimer = 0;
    }
    showEmpty(message);
  }

  function scheduleExpiry(session) {
    if (expiryTimer) {
      window.clearTimeout(expiryTimer);
    }
    const remaining = Number(session.expiresAt) - Date.now();
    if (remaining <= 0) {
      lock("本次查询已过期，请重新验证。");
      return;
    }
    expiryTimer = window.setTimeout(() => {
      lock("本次查询已过期，请重新验证。");
    }, remaining);
  }

  function logout() {
    lock("本次查询已结束，请重新验证。");
    window.location.replace("index.html");
  }

  function boot() {
    try {
      const state = readSession();
      if (state.status === "ok") {
        currentSession = state.session;
        renderRecord(state.session.record);
        scheduleExpiry(state.session);
        return;
      }

      if (state.status === "expired") {
        showEmpty("本次查询已过期，请重新验证。");
      } else if (state.status === "unavailable") {
        showEmpty("浏览器会话存储不可用，请检查隐私设置后重新查询。");
      } else {
        showEmpty("成绩单需要验证编码与姓名后才能查看。");
      }
    } catch (error) {
      showEmpty("成绩单读取失败，请返回查询页重试。");
    }
  }

  function checkExpiry() {
    if (!currentSession) {
      return;
    }
    if (Number(currentSession.expiresAt) <= Date.now()) {
      lock("本次查询已过期，请重新验证。");
    }
  }

  function startConfetti() {
    if (confettiStarted || !confettiCanvas) {
      return;
    }
    if (
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const context = confettiCanvas.getContext("2d");
    if (!context) {
      return;
    }
    confettiStarted = true;

    const rect = confettiCanvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    confettiCanvas.width = Math.round(width * dpr);
    confettiCanvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#f0cf86", "#fff5dc", "#8cc7a7", "#e58a75", "#e8b85b", "#d9a441"];
    const count = Math.min(170, Math.max(70, Math.round(width / 6)));
    const particles = [];
    for (let i = 0; i < count; i += 1) {
      particles.push({
        x: Math.random() * width,
        y: -20 - Math.random() * height * 0.5,
        vx: (Math.random() - 0.5) * 1.1,
        vy: 1.2 + Math.random() * 2.8,
        size: 3 + Math.random() * 5,
        color: colors[i % colors.length],
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.18,
        shape: i % 3,
        sway: Math.random() * Math.PI * 2,
      });
    }

    const startedAt = performance.now();
    const duration = 4600;

    function frame(now) {
      const elapsed = now - startedAt;
      context.clearRect(0, 0, width, height);
      const alpha = elapsed > 3300 ? Math.max(0, 1 - (elapsed - 3300) / 1200) : 1;

      for (const particle of particles) {
        particle.sway += 0.03;
        particle.x += particle.vx + Math.sin(particle.sway) * 0.45;
        particle.y += particle.vy;
        particle.vy += 0.018;
        particle.rotation += particle.spin;

        if (particle.y > height + 24) {
          particle.y = -20;
          particle.x = Math.random() * width;
          particle.vy = 1.2 + Math.random() * 2.8;
        }

        context.save();
        context.globalAlpha = alpha;
        context.translate(particle.x, particle.y);
        context.rotate(particle.rotation);
        context.fillStyle = particle.color;
        if (particle.shape === 0) {
          context.fillRect(-particle.size / 2, -particle.size, particle.size, particle.size * 2);
        } else if (particle.shape === 1) {
          context.beginPath();
          context.arc(0, 0, particle.size * 0.72, 0, Math.PI * 2);
          context.fill();
        } else {
          context.beginPath();
          context.moveTo(0, -particle.size);
          context.lineTo(particle.size * 0.72, particle.size);
          context.lineTo(-particle.size * 0.72, particle.size);
          context.closePath();
          context.fill();
        }
        context.restore();
      }

      if (elapsed < duration) {
        window.requestAnimationFrame(frame);
      } else {
        context.clearRect(0, 0, width, height);
      }
    }

    window.requestAnimationFrame(frame);
  }

  if (printButton) {
    printButton.addEventListener("click", () => {
      checkExpiry();
      if (!resultMain.hidden) {
        window.print();
      }
    });
  }

  if (logoutButton) {
    logoutButton.addEventListener("click", logout);
  }
  if (logoutLink) {
    logoutLink.addEventListener("click", logout);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkExpiry();
    }
  });

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) {
      return;
    }
    const state = readSession();
    if (state.status === "ok") {
      const previousKey = currentSession
        ? `${currentSession.record.code}\u0000${currentSession.record.name}`
        : null;
      const nextKey = `${state.session.record.code}\u0000${state.session.record.name}`;
      if (previousKey !== nextKey) {
        confettiStarted = false;
        const context = confettiCanvas ? confettiCanvas.getContext("2d") : null;
        if (context) {
          context.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        }
      }
      currentSession = state.session;
      // Re-render so a restored page can never show a previous student's DOM.
      renderRecord(state.session.record);
      scheduleExpiry(state.session);
    } else {
      lock(
        state.status === "expired"
          ? "本次查询已过期，请重新验证。"
          : "本次查询已结束，请重新验证。",
      );
    }
  });

  boot();
})();
