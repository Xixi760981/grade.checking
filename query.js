(function () {
  "use strict";

  const SESSION_KEY = "gradebook.student.v1";
  const SESSION_TTL = 2 * 60 * 60 * 1000;

  const form = document.getElementById("query-form");
  const codeInput = document.getElementById("student-code");
  const nameInput = document.getElementById("student-name");
  const message = document.getElementById("form-message");
  const submitButton = document.getElementById("submit-button");
  const panel = document.querySelector(".login-panel");
  const codeShell = codeInput.closest(".input-shell");
  const nameShell = nameInput.closest(".input-shell");

  if (!form || !codeInput || !nameInput || !message || !submitButton) {
    return;
  }

  let busy = false;
  let failedAttempts = 0;
  let lastFailureAt = 0;

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function clearStoredSession() {
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch (error) {
      /* Storage can be unavailable in restricted browsers. */
    }
  }

  // Do not keep a previous student's temporary record after returning here.
  clearStoredSession();

  function setMessage(text, tone) {
    message.textContent = text;
    message.classList.toggle("is-success", tone === "success");
  }

  function setInvalid(input, shell, invalid) {
    input.setAttribute("aria-invalid", invalid ? "true" : "false");
    if (shell) {
      shell.classList.toggle("is-invalid", invalid);
    }
  }

  function setLoading(loading) {
    busy = loading;
    submitButton.disabled = loading;
    submitButton.classList.toggle("is-loading", loading);
    submitButton.setAttribute("aria-busy", loading ? "true" : "false");
    form.setAttribute("aria-busy", loading ? "true" : "false");
    codeInput.disabled = loading;
    nameInput.disabled = loading;
  }

  function shakePanel() {
    panel.classList.remove("is-shaking");
    void panel.offsetWidth;
    panel.classList.add("is-shaking");
    window.setTimeout(() => panel.classList.remove("is-shaking"), 460);
  }

  function showUnavailable() {
    setMessage("查询服务暂时不可用，请刷新页面后重试。", "error");
    submitButton.disabled = true;
  }

  if (
    !window.GradebookCrypto ||
    !window.GradebookCrypto.supported ||
    !window.GRADEBOOK_DATA
  ) {
    showUnavailable();
    return;
  }

  codeInput.addEventListener("input", () => {
    setInvalid(codeInput, codeShell, false);
  });

  nameInput.addEventListener("input", () => {
    setInvalid(nameInput, nameShell, false);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (busy) {
      return;
    }

    // A failed attempt must not leave an older student's record in this tab.
    clearStoredSession();

    const code = window.GradebookCrypto.normalizeCode(codeInput.value);
    const name = window.GradebookCrypto.normalizeName(nameInput.value);
    let hasError = false;

    if (!code) {
      setInvalid(codeInput, codeShell, true);
      hasError = true;
    }
    if (!name) {
      setInvalid(nameInput, nameShell, true);
      hasError = true;
    }
    if (hasError) {
      setMessage("请填写编码和姓名后再查询。", "error");
      (code ? nameInput : codeInput).focus();
      return;
    }

    setInvalid(codeInput, codeShell, false);
    setInvalid(nameInput, nameShell, false);
    setMessage("", "error");
    setLoading(true);

    try {
      const cooldown =
        failedAttempts > 0
          ? Math.min(5000, 600 * Math.pow(2, failedAttempts - 1))
          : 0;
      const elapsed = Date.now() - lastFailureAt;
      if (cooldown > elapsed) {
        await delay(cooldown - elapsed);
      }

      const found = await window.GradebookCrypto.findEntry(code, name);
      if (!found) {
        throw new Error("NOT_FOUND");
      }

      const record = await window.GradebookCrypto.decryptEntry(found);
      const session = {
        v: 1,
        issuedAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL,
        record,
      };

      try {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch (storageError) {
        throw new Error("STORAGE_UNAVAILABLE");
      }

      setMessage("验证通过，正在打开成绩单…", "success");
      window.location.assign("result.html");
    } catch (error) {
      setLoading(false);

      if (error && error.message === "STORAGE_UNAVAILABLE") {
        setMessage(
          "浏览器无法保存本次查询状态，请允许站点使用会话存储后重试。",
          "error",
        );
        return;
      }

      if (error && error.message === "DATA_UNAVAILABLE") {
        setMessage("成绩数据加载失败，请刷新页面后重试。", "error");
        return;
      }

      failedAttempts += 1;
      lastFailureAt = Date.now();
      setMessage("编码或姓名不匹配，请核对成绩表后重试。", "error");
      shakePanel();
      nameInput.focus();
      nameInput.select();
    } finally {
      setLoading(false);
    }
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      clearStoredSession();
      form.reset();
      setMessage("", "error");
      setInvalid(codeInput, codeShell, false);
      setInvalid(nameInput, nameShell, false);
      setLoading(false);
    }
  });
})();
