(() => {
  'use strict';

  // ─────────────────────────────────────────────────────────────
  // X가 화면 구조를 바꿔서 버튼이 안 보이면 여기 선택자만 고치면 돼요.
  // ─────────────────────────────────────────────────────────────
  const SEL = {
    article: 'article[data-testid="tweet"]',
    group: 'div[role="group"]',
    like: '[data-testid="like"]',
    unlike: '[data-testid="unlike"]',
    retweet: '[data-testid="retweet"]',
    unretweet: '[data-testid="unretweet"]',
    retweetConfirm: '[data-testid="retweetConfirm"]',
    unretweetConfirm: '[data-testid="unretweetConfirm"]',
    bookmark: '[data-testid="bookmark"], [data-testid="removeBookmark"]',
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

  // 여러 버튼을 빠르게 눌러도 리포스트 메뉴끼리 꼬이지 않게 하나씩 처리해요.
  let queue = Promise.resolve();
  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function closeMenu() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  // ── 게시물 상태 ──────────────────────────────────────────────
  // 기준은 게시물(article)이 아니라 액션 바(group)예요.
  // 이미지 상세 화면처럼 액션 바가 article 밖에 있는 경우도 있어서요.
  const isLiked = (g) => !!g.querySelector(SEL.unlike);
  const isReposted = (g) => !!g.querySelector(SEL.unretweet);

  function repostButton(g) {
    const b = g.querySelector(SEL.retweet);
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return null;
    return b;
  }

  // 비공개 계정처럼 리포스트가 막힌 글은 좋아요만 되면 완료로 봐요.
  const isDone = (g) => isLiked(g) && (isReposted(g) || !repostButton(g));

  // ── 동작 ─────────────────────────────────────────────────────
  async function boost(g) {
    if (!isLiked(g)) {
      const like = g.querySelector(SEL.like);
      if (like) {
        like.click();
        await waitFor(() => isLiked(g));
      }
    }

    if (!isReposted(g)) {
      const rt = repostButton(g);
      if (rt) {
        rt.click();
        const confirm = await waitFor(() => document.querySelector(SEL.retweetConfirm));
        if (confirm) {
          confirm.click();
          await waitFor(() => isReposted(g));
        } else {
          closeMenu();
        }
      }
    }
  }

  // 완료 상태에서 다시 누르면 좋아요와 리포스트를 함께 취소해요.
  async function unboost(g) {
    if (isLiked(g)) {
      const unlike = g.querySelector(SEL.unlike);
      if (unlike) {
        unlike.click();
        await waitFor(() => !isLiked(g));
      }
    }

    if (isReposted(g)) {
      const unrt = g.querySelector(SEL.unretweet);
      if (unrt) {
        unrt.click();
        const confirm = await waitFor(() => document.querySelector(SEL.unretweetConfirm));
        if (confirm) {
          confirm.click();
          await waitFor(() => !isReposted(g));
        } else {
          closeMenu();
        }
      }
    }
  }

  function render(g, btn) {
    const done = isDone(g);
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

  // 게시물 상세 페이지의 본문 글인지 확인해요. (그 아래 답글들은 타임라인과 같은 배치)
  function isFocalArticle(article) {
    if (article.getAttribute('tabindex') === '-1') return true;
    const m = location.pathname.match(/\/status\/(\d+)/);
    if (!m) return false;
    const timeLink = article.querySelector('a[href*="/status/"] time');
    const href = timeLink && timeLink.closest('a').getAttribute('href');
    return !!href && new RegExp(`/status/${m[1]}$`).test(href);
  }

  // 상세 페이지 본문과 이미지 상세 화면이면 true
  function isDetailLayout(group) {
    const article = group.closest(SEL.article);
    return !article || isFocalArticle(article);
  }

  function place(group, wrap) {
    const items = [...group.children].filter((c) => c !== wrap);
    let anchor;

    if (isDetailLayout(group)) {
      // 상세: 공유하기(맨 오른쪽) 바로 왼쪽
      anchor = items[items.length - 1];
    } else {
      // 타임라인: 북마크 바로 왼쪽 (없으면 공유하기 왼쪽)
      const bookmark = group.querySelector(SEL.bookmark);
      anchor = bookmark ? outerWrapper(bookmark, group) : items[items.length - 1];
    }

    if (!anchor) {
      if (wrap.parentElement !== group) group.appendChild(wrap);
      return;
    }
    if (anchor.previousElementSibling !== wrap) {
      anchor.parentElement.insertBefore(wrap, anchor);
    }
  }

  function inject(group) {
    let wrap = group.querySelector(`.${WRAP_CLASS}`);
    let btn = wrap && wrap.querySelector(`.${BTN_CLASS}`);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = WRAP_CLASS;
      btn = createButton();
      wrap.appendChild(btn);
    }

    place(group, wrap);

    // 색과 크기는 답글 아이콘을 따라가요.
    // (이미지 상세 화면은 흰색이고, 상세 화면들은 아이콘이 22.5px로 더 커서요)
    const neighborIcon = group.querySelector('[data-testid="reply"] svg');
    if (neighborIcon) {
      const c = getComputedStyle(neighborIcon).color;
      if (c && wrap.style.getPropertyValue('--xlr-idle') !== c) {
        wrap.style.setProperty('--xlr-idle', c);
      }
      const w = neighborIcon.getBoundingClientRect().width;
      if (w > 0) {
        const size = `${Math.round(w * 100) / 100}px`;
        if (wrap.style.getPropertyValue('--xlr-size') !== size) {
          wrap.style.setProperty('--xlr-size', size);
        }
      }
    }

    if (!btn.classList.contains('busy')) render(group, btn);
  }

  // ── 무한 스크롤 대응 ──────────────────────────────────────────
  let scheduled = false;
  function scan() {
    scheduled = false;
    const groups = new Set();
    document.querySelectorAll(`${SEL.like}, ${SEL.unlike}`).forEach((b) => {
      const g = b.closest(SEL.group);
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
    attributeFilter: ['data-testid'],
  });

  scheduleScan();
})();
