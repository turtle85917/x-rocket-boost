(() => {
  'use strict';

  // ─────────────────────────────────────────────────────────────
  // X가 화면 구조를 바꿔서 버튼이 안 보이면 여기만 고치면 돼요.
  // (2026-12 개편 기준: data-testid 대신 data-engagement-action + aria-pressed)
  // ─────────────────────────────────────────────────────────────
  const ACTION_ATTR = 'data-engagement-action';
  const SEL = {
    group: 'div[role="group"]',
    article: 'article',
    // 상세 페이지 본문 글은 이 요소의 tabindex가 -1이에요. (답글·타임라인은 0)
    navStop: '[data-navigation-stop]',
    // 재게시/재게시 취소 메뉴. 첫 번째 항목이 재게시(또는 취소), 두 번째가 인용이에요.
    menuItem: '[role="menu"] [role="menuitem"]',
  };

  const BTN_CLASS = 'xlr-rocket';
  const WRAP_CLASS = 'xlr-wrap';
  const WAIT_TIMEOUT_MS = 4000;
  const LABEL_IDLE = '좋아요 + 리포스트';
  const LABEL_DONE = '좋아요 + 리포스트 취소';

  // Tabler Icons "rocket" (MIT)
  const ROCKET_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path class="xlr-body" d="M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3 -5a9 9 0 0 0 6 -8a3 3 0 0 0 -3 -3a9 9 0 0 0 -8 6a6 6 0 0 0 -5 3" />
      <path class="xlr-body" d="M7 14a6 6 0 0 0 -3 6a6 6 0 0 0 6 -3" />
      <circle class="xlr-window" cx="15" cy="9" r="1" />
    </svg>`;

  // ── 유틸 ──────────────────────────────────────────────────────
  function waitFor(check, timeout = WAIT_TIMEOUT_MS) {
    return new Promise((resolve) => {
      const start = Date.now();
      (function poll() {
        const found = check();
        if (found) return resolve(found);
        if (Date.now() - start > timeout) return resolve(null);
        setTimeout(poll, 50);
      })();
    });
  }

  // 여러 버튼을 빠르게 눌러도 메뉴끼리 꼬이지 않게 하나씩 처리해요.
  let queue = Promise.resolve();
  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function closeMenu() {
    const target = document.activeElement || document;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  // 액션 이름표가 붙은 요소 (래퍼 div일 수도, 버튼 자체일 수도 있어요)
  const actionEl = (g, name) => g.querySelector(`[${ACTION_ATTR}="${name}"]`);

  function actionButton(g, name) {
    const el = actionEl(g, name);
    if (!el) return null;
    return el.tagName === 'BUTTON' ? el : el.querySelector('button');
  }

  const pressed = (btn) => !!btn && btn.getAttribute('aria-pressed') === 'true';

  // ── 게시물 상태 ──────────────────────────────────────────────
  const isLiked = (g) => pressed(actionButton(g, 'like'));
  const isReposted = (g) => pressed(actionButton(g, 'retweet'));

  function canRepost(g) {
    const b = actionButton(g, 'retweet');
    return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
  }

  // 비공개 계정처럼 리포스트가 막힌 글은 좋아요만 되면 완료로 봐요.
  const isDone = (g) => isLiked(g) && (isReposted(g) || !canRepost(g));

  // ── 동작 ─────────────────────────────────────────────────────
  async function toggleLike(g, want) {
    if (isLiked(g) === want) return;
    const btn = actionButton(g, 'like');
    if (!btn) return;
    btn.click();
    await waitFor(() => isLiked(g) === want);
  }

  // 재게시 버튼을 누르면 메뉴가 열리고, 첫 항목이 재게시(이미 했다면 재게시 취소)예요.
  async function toggleRepost(g, want) {
    if (isReposted(g) === want) return;
    if (want && !canRepost(g)) return;
    const btn = actionButton(g, 'retweet');
    if (!btn) return;

    btn.click();
    const item = await waitFor(() =>
      btn.getAttribute('aria-expanded') === 'true' && document.querySelector(SEL.menuItem)
    );
    if (item) {
      item.click();
      await waitFor(() => isReposted(g) === want);
    } else {
      closeMenu();
    }
  }

  // 메뉴가 닫히면 X가 포커스를 재게시 버튼으로 돌려놔서 흰 테두리가 남아요.
  // 포커스가 이 액션 바 안에 남아 있으면 풀어 줘요. (복원이 조금 늦게 일어나서 몇 번 확인해요)
  function releaseFocus(g) {
    [0, 100, 300].forEach((ms) =>
      setTimeout(() => {
        const el = document.activeElement;
        if (el && el !== document.body && g.contains(el)) el.blur();
      }, ms)
    );
  }

  async function boost(g) {
    await toggleLike(g, true);
    await toggleRepost(g, true);
  }

  // 완료 상태에서 다시 누르면 좋아요와 리포스트를 함께 취소해요.
  async function unboost(g) {
    await toggleLike(g, false);
    await toggleRepost(g, false);
  }

  function render(g, btn) {
    const done = isDone(g);
    // 값이 바뀔 때만 써요. (같은 값을 다시 써도 감시 장치가 반응해서 무한 반복이 생겨요)
    if (btn.getAttribute('aria-pressed') === String(done)) return;
    btn.classList.toggle('done', done);
    btn.setAttribute('aria-pressed', String(done));
    const label = done ? LABEL_DONE : LABEL_IDLE;
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  function createButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = BTN_CLASS;
    btn.innerHTML = ROCKET_SVG;

    btn.addEventListener('click', (e) => {
      // 게시물 상세로 이동하는 클릭이 같이 일어나지 않게 막아요.
      e.preventDefault();
      e.stopPropagation();

      const g = btn.closest(SEL.group);
      if (!g || btn.classList.contains('busy')) return;

      // 둘 다 된 상태면 취소, 하나라도 안 됐으면 채워서 완료로 만들어요.
      const action = isDone(g) ? unboost : boost;

      btn.classList.add('busy');
      enqueue(() => action(g)).finally(() => {
        btn.classList.remove('busy');
        render(g, btn);
        releaseFocus(g);
      });
    });

    return btn;
  }

  // ── 위치 ─────────────────────────────────────────────────────
  // 버튼을 감싼 가장 바깥 래퍼(형제가 생기기 직전 요소)를 찾아요.
  function outerWrapper(el, stopAt) {
    let node = el;
    while (
      node.parentElement &&
      node.parentElement !== stopAt &&
      node.parentElement.children.length === 1
    ) {
      node = node.parentElement;
    }
    return node;
  }

  // 상세 페이지 본문 글이거나 이미지 상세 화면(게시물 블록 밖의 액션 바)이면 true
  function isDetailLayout(g) {
    if (!g.closest(SEL.article)) return true;
    const stop = g.closest(SEL.navStop);
    return !!stop && stop.getAttribute('tabindex') === '-1';
  }

  function place(g, wrap) {
    // 상세: 공유하기 바로 왼쪽 / 타임라인: 북마크 바로 왼쪽
    const target = isDetailLayout(g)
      ? actionEl(g, 'share')
      : actionEl(g, 'bookmark') || actionEl(g, 'share');

    if (!target) {
      if (wrap.parentElement !== g) g.appendChild(wrap);
      return;
    }
    const anchor = outerWrapper(target, g);
    if (anchor.previousElementSibling !== wrap) {
      anchor.parentElement.insertBefore(wrap, anchor);
    }
  }

  function inject(g) {
    let wrap = g.querySelector(`.${WRAP_CLASS}`);
    let btn = wrap && wrap.querySelector(`.${BTN_CLASS}`);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = WRAP_CLASS;
      btn = createButton();
      wrap.appendChild(btn);
    }

    place(g, wrap);

    // 색과 크기는 답글 아이콘을 따라가요.
    const replyIcon = actionEl(g, 'reply')?.querySelector('svg');
    if (replyIcon) {
      const c = getComputedStyle(replyIcon).color;
      if (c && wrap.style.getPropertyValue('--xlr-idle') !== c) {
        wrap.style.setProperty('--xlr-idle', c);
      }
      const w = replyIcon.getBoundingClientRect().width;
      if (w > 0) {
        const size = `${Math.round(w * 100) / 100}px`;
        if (wrap.style.getPropertyValue('--xlr-size') !== size) {
          wrap.style.setProperty('--xlr-size', size);
        }
      }
    }

    if (!btn.classList.contains('busy')) render(g, btn);
  }

  // ── 무한 스크롤 대응 ──────────────────────────────────────────
  let scheduled = false;
  function scan() {
    scheduled = false;
    const groups = new Set();
    document.querySelectorAll(`[${ACTION_ATTR}="like"]`).forEach((el) => {
      const g = el.closest(SEL.group);
      if (g) groups.add(g);
    });
    groups.forEach(inject);
  }
  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(scan);
  }

  new MutationObserver(scheduleScan).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-pressed'],
  });

  scheduleScan();
})();
