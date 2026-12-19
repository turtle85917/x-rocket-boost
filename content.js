(() => {
  'use strict';

  // X 화면에 따라 액션 이름이 래퍼에 있거나 버튼 자체에 있어요.
  const ACTION = {
    like: '[data-engagement-action="like"], [data-testid="like"], [data-testid="unlike"]',
    retweet: '[data-engagement-action="retweet"], [data-engagement-action="repost"], [data-testid="retweet"], [data-testid="unretweet"]',
    reply: '[data-engagement-action="reply"], [data-testid="reply"]',
    bookmark: '[data-engagement-action="bookmark"], [data-testid="bookmark"], [data-testid="removeBookmark"]',
    share: '[data-engagement-action="share"], [data-testid="share"]',
  };
  const CONFIRM = '[data-testid="retweetConfirm"], [data-testid="unretweetConfirm"]';
  const SEL = {
    group: '[role="group"]',
    article: 'article',
    detail: 'article[tabindex="-1"], [data-navigation-stop][tabindex="-1"], [role="dialog"]',
    menuItem: `[role="menu"] [role="menuitem"], ${CONFIRM}`,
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

  const actionEl = (g, name) => g.querySelector(ACTION[name]);

  function actionButton(g, name) {
    const el = actionEl(g, name);
    const selector = 'button, [role="button"]';
    if(!el) return null;
    return el.matches(selector) ? el : el.querySelector(selector);
  }

  // 구형 화면에서는 누르면 data-testid가 바뀌고, 신형에서는 aria-pressed가 바뀌어요.
  function pressed(g, name) {
    const btn = actionButton(g, name);
    if(!btn) return false;
    return btn.dataset.testid === 'un' + name || btn.getAttribute('aria-pressed') === 'true';
  }

  const isLiked = (g) => pressed(g, 'like');
  const isReposted = (g) => pressed(g, 'retweet');

  function canRepost(g) {
    const b = actionButton(g, 'retweet');
    return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
  }

  // 비공개 계정처럼 리포스트가 막힌 글은 좋아요만 되면 완료로 봐요.
  const isDone = (g) => isLiked(g) && (isReposted(g) || !canRepost(g));

  // ── 동작 ─────────────────────────────────────────────────────
  async function toggleLike(g, want) {
    if(!g.isConnected || isLiked(g) === want) return;
    const btn = actionButton(g, 'like');
    if (!btn) return;
    btn.click();
    await waitFor(() => !g.isConnected || isLiked(g) === want);
  }

  // 기존 메뉴나 인용을 누르지 않도록 새로 표시된 재게시 항목만 찾아요.
  function visibleItems() {
    return [...document.querySelectorAll(SEL.menuItem)].filter(item =>
      item.getClientRects().length && !item.closest('[hidden], [aria-hidden="true"]')
    );
  }

  function repostItem(btn, before, want) {
    const id = btn.getAttribute('aria-controls');
    const menu = id && document.getElementById(id);
    const confirm = want ? 'retweetConfirm' : 'unretweetConfirm';
    const label = want
      ? /^(재게시|리포스트|리트윗|repost|retweet|リポスト|リツイート)(하기|する)?$/i
      : /^((재게시|리포스트|리트윗) (실행 )?취소(하기)?|undo (repost|retweet)|(リポスト|リツイート)を取り消す)$/i;
    const items = visibleItems().filter(item => {
      if(before.has(item) || item.matches('[aria-disabled="true"], :disabled')) return false;
      if(menu && !menu.contains(item)) return false;
      if(item.matches(CONFIRM)) return item.dataset.testid === confirm;
      if(item.querySelector(CONFIRM) || item.parentElement.closest(CONFIRM)) return false;
      if(!menu && btn.getAttribute('aria-expanded') !== 'true') return false;
      return label.test((item.getAttribute('aria-label') || item.textContent).trim()) ||
        !!item.querySelector('use[href="#icon-repost"]');
    });
    return items.length === 1 ? items[0] : null;
  }

  async function toggleRepost(g, want) {
    if(!g.isConnected || isReposted(g) === want || !canRepost(g)) return;
    const btn = actionButton(g, 'retweet');
    const before = new Set(visibleItems());
    btn.click();

    // 메뉴가 열리면서 버튼 노드가 교체될 수 있어요.
    const item = await waitFor(() => {
      if(!g.isConnected || isReposted(g) === want) return true;
      const current = actionButton(g, 'retweet');
      return current && repostItem(current, before, want);
    });
    if(item === true) return;
    if(item) {
      item.click();
      await waitFor(() => !g.isConnected || isReposted(g) === want);
    } else if(actionButton(g, 'retweet')?.getAttribute('aria-expanded') === 'true') {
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

  function shareEl(g) {
    const share = actionEl(g, 'share');
    if(share) return share;

    // data-testid가 없는 공유 메뉴는 좋아요 뒤에 있어요. 앞쪽 재게시 메뉴는 제외해요.
    const like = actionEl(g, 'like');
    if(!like) return null;
    const menus = g.querySelectorAll('button[aria-haspopup="menu"]');
    return Array.from(menus).findLast(btn =>
      like.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING
    );
  }

  function place(g, wrap) {
    // 사진 하단과 옆 패널은 같은 대화상자 안에 있지만 각각 별도의 액션 바예요.
    const detail = !g.closest(SEL.article) || g.closest(SEL.detail);
    const target = detail
      ? shareEl(g) || actionEl(g, 'bookmark')
      : actionEl(g, 'bookmark') || shareEl(g);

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
    document.querySelectorAll(ACTION.like).forEach((el) => {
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
    attributeFilter: ['aria-pressed', 'aria-disabled', 'disabled', 'data-testid', 'data-engagement-action', 'aria-haspopup', 'tabindex'],
  });

  scheduleScan();
})();
