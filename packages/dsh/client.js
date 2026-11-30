/**
 * project-workbench DSH client (Phase 1 minimal board).
 *
 * Plain JS on purpose: no build step yet. React comes from the DSH client
 * module table via the loader `require`.
 *
 * Cards trigger real dispatch/accept/reject actions. The steward command dock
 * below the board sends owner commands through the deterministic steward RPC.
 * The project-main agent owns claim/report transitions.
 */
window.__ModuleLoader__.load({
  id: 'dsh-project-workbench',
  factory: (require) => {
    const React = require('react')
    const module = { exports: {} }
    const exports = module.exports
    const h = React.createElement

    const PANEL_KEY = 'project-workbench'
    const COLUMNS = [
      { id: 'todo', label: '待办' },
      { id: 'in_progress', label: '进行中' },
      { id: 'review', label: '待验收' },
      { id: 'done', label: '已完成' },
    ]

    const S = {
      page: {
        padding: '20px 24px 40px',
        height: '100%',
        overflow: 'auto',
        fontFamily: 'var(--dsh-font-family-sans, sans-serif)',
        color: 'var(--dsw-alias-text-primary, inherit)',
      },
      row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      title: { fontSize: '22px', margin: 0 },
      small: { fontSize: '12px', opacity: 0.65 },
      tabs: {
        display: 'flex',
        gap: '6px',
        overflowX: 'auto',
        padding: '10px 0',
        marginTop: '12px',
        borderBottom: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.25))',
      },
      tab: {
        border: '1px solid transparent',
        background: 'transparent',
        color: 'inherit',
        borderRadius: '8px',
        padding: '7px 10px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        fontSize: '13px',
      },
      tabActive: {
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))',
      },
      panel: {
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.25))',
        borderRadius: '12px',
        padding: '12px',
        marginTop: '12px',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
      },
      formRow: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' },
      input: {
        padding: '7px 9px',
        borderRadius: '7px',
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        color: 'inherit',
        fontSize: '13px',
        minWidth: '180px',
      },
      board: {
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(220px, 1fr))',
        gap: '12px',
        alignItems: 'start',
        minWidth: '940px',
        marginTop: '12px',
      },
      column: {
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.25))',
        borderRadius: '12px',
        padding: '10px',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        minHeight: '160px',
      },
      card: {
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.22))',
        borderRadius: '10px',
        padding: '10px',
        marginTop: '8px',
        background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.06))',
        display: 'grid',
        gap: '6px',
      },
      attention: {
        fontSize: '11px',
        borderRadius: '999px',
        padding: '2px 7px',
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
        alignSelf: 'start',
      },
      error: { color: 'var(--dsw-alias-text-error, #b42318)', fontSize: '13px', marginTop: '8px' },
      muted: { opacity: 0.62, fontSize: '12px' },
      stewardPanel: {
        border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
        borderRadius: '12px',
        padding: '12px',
        marginTop: '16px',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        position: 'sticky',
        bottom: '0',
      },
      stewardMessages: { display: 'grid', gap: '6px', maxHeight: '180px', overflow: 'auto', margin: '8px 0' },
      bubble: { fontSize: '12px', padding: '6px 8px', borderRadius: '8px', whiteSpace: 'pre-wrap', lineHeight: 1.45, maxWidth: '95%' },
      bubbleUser: { justifySelf: 'end', background: 'var(--dsw-alias-bg-accent, rgba(80,120,220,.16))' },
      bubbleSteward: { justifySelf: 'start', background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))' },
      bubbleError: { justifySelf: 'start', color: 'var(--dsw-alias-text-error, #b42318)' },
    }

    function Button({ children, onClick, disabled, primary }) {
      return h('button', {
        type: 'button',
        onClick,
        disabled,
        style: {
          padding: '6px 10px',
          borderRadius: '7px',
          border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
          background: primary
            ? 'var(--dsw-alias-bg-accent, rgba(80,120,220,.18))'
            : 'var(--dsw-alias-bg-layer-1, transparent)',
          color: 'inherit',
          cursor: disabled ? 'not-allowed' : 'pointer',
          fontSize: '12px',
          opacity: disabled ? 0.55 : 1,
        },
      }, children)
    }

    function WorkbenchIcon({ size = 16 } = {}) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('rect', { x: 1.8, y: 2.6, width: 3.4, height: 10.8, rx: 1 }),
      h('rect', { x: 6.3, y: 2.6, width: 3.4, height: 6.6, rx: 1 }),
      h('rect', { x: 10.8, y: 2.6, width: 3.4, height: 8.6, rx: 1 }))
    }

    function Field({ label, children }) {
      return h('label', { style: { display: 'grid', gap: '3px', fontSize: '12px' } },
        h('span', { style: S.small }, label),
        children)
    }

    function CardView({ card, api, run, busy }) {
      const [rejecting, setRejecting] = React.useState(false)
      const [accepting, setAccepting] = React.useState(false)
      const [note, setNote] = React.useState('')
      const [acceptNote, setAcceptNote] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const attention = card.attention?.[0]
      const actions = []

      if (card.status === 'todo') {
        actions.push(h(Button, {
          key: 'dispatch',
          disabled: busy,
          primary: true,
          onClick: async () => {
            const result = await run(() => api.dispatch(card.id))
            if (result?.sessionId) setNotice(`已派单 · ${result.sessionId.slice(0, 8)}`)
          },
        }, '派单给主 agent'))
      }
      if (card.status === 'review') {
        actions.push(h(Button, {
          key: 'audit',
          disabled: busy,
          onClick: async () => {
            const result = await run(() => api.steward(`/audit ${card.id}`, card.projectId))
            if (result?.reply) setNotice(result.reply)
          },
        }, '只读审计'))
        actions.push(h(Button, {
          key: 'accept',
          disabled: busy,
          primary: true,
          onClick: () => setAccepting(value => !value),
        }, '验收'))
        actions.push(h(Button, {
          key: 'reject',
          disabled: busy,
          onClick: () => setRejecting(value => !value),
        }, '打回'))
      }
      if (card.status !== 'done' && !card.archivedAt) {
        actions.push(h(Button, {
          key: 'cancel',
          disabled: busy,
          onClick: () => {
            if (window.confirm('取消并回流到待办？')) run(() => api.cancel(card.id, 'return'))
          },
        }, '取消回流'))
      }

      return h('div', { style: S.card },
        h('div', { style: { ...S.row, justifyContent: 'space-between', gap: '6px' } },
          h('strong', { style: { fontSize: '13px', lineHeight: 1.35 } }, card.title),
          h('span', { style: S.small }, card.priority)),
        h('div', { style: { ...S.row, gap: '6px' } },
          h('span', { style: S.small }, `#${card.id.slice(0, 8)}`),
          card.attempt > 0 ? h('span', { style: S.small }, `尝试 ${card.attempt}`) : null,
          card.returnCount > 0 ? h('span', { style: S.small }, `退回 ${card.returnCount}`) : null),
        attention ? h('span', { style: S.attention, title: attention.reason }, `需要你 · ${attention.kind}`) : null,
        card.requirement ? h('div', { style: { fontSize: '12px', opacity: 0.8, lineHeight: 1.4 } }, card.requirement) : null,
        card.acceptance?.length
          ? h('div', { style: S.small }, `验收：${card.acceptance.map(item => item.criteria).join('；')}`)
          : null,
        card.claim ? h('div', { style: S.small }, `claim: ${card.claim.owner}`) : null,
        notice ? h('div', { style: { ...S.small, whiteSpace: 'pre-wrap' } }, notice) : null,
        accepting
          ? h('div', { style: { display: 'grid', gap: '6px' } },
              h('input', {
                style: { ...S.input, minWidth: 0 },
                placeholder: '验收备注（可空）',
                value: acceptNote,
                onChange: event => setAcceptNote(event.target.value),
              }),
              h('div', { style: S.row },
                h(Button, {
                  primary: true,
                  disabled: busy,
                  onClick: async () => {
                    const result = await run(() => api.accept(card.id, acceptNote))
                    if (result) {
                      setAccepting(false)
                      setAcceptNote('')
                    }
                  },
                }, '确认验收'),
                h(Button, { onClick: () => setAccepting(false) }, '取消')))
          : null,
        rejecting
          ? h('div', { style: { display: 'grid', gap: '6px' } },
              h('input', {
                style: { ...S.input, minWidth: 0 },
                placeholder: '打回原因（必填）',
                value: note,
                onChange: event => setNote(event.target.value),
              }),
              h('div', { style: S.row },
                h(Button, {
                  disabled: busy || note.trim().length === 0,
                  onClick: async () => {
                    const result = await run(() => api.reject(card.id, note))
                    if (result) {
                      setRejecting(false)
                      setNote('')
                    }
                  },
                }, '确认打回'),
                h(Button, { onClick: () => setRejecting(false) }, '取消')))
          : null,
        actions.length ? h('div', { style: { ...S.row, marginTop: '2px' } }, actions) : null)
    }

    function WorkbenchPanel({ api }) {
      const [snapshot, setSnapshot] = React.useState(null)
      const [selectedId, setSelectedId] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [showProjectForm, setShowProjectForm] = React.useState(false)
      const [showCardForm, setShowCardForm] = React.useState(false)
      const [projectDraft, setProjectDraft] = React.useState({ name: '', cwd: '', acceptance: '', kind: 'agent', visibility: 'normal' })
      const [cardDraft, setCardDraft] = React.useState({ title: '', requirement: '', acceptance: '' })
      const [showSteward, setShowSteward] = React.useState(true)
      const stewardListRef = React.useRef(null)
      const [latestDigest, setLatestDigest] = React.useState(null)
      const [resources, setResources] = React.useState(null)
      const [stewardInput, setStewardInput] = React.useState('')
      const [stewardMessages, setStewardMessages] = React.useState([{
        role: 'steward',
        text: '你好，我是项目工作台管家。输入 /status、/digest、/dispatch、/accept、/reject、/return、/create 等指令，动作会真实执行。',
      }])

      const refresh = React.useCallback(async (silent = false) => {
        if (!silent) setBusy(true)
        try {
          const [value, scheduledDigest, resourceState] = await Promise.all([
            api.state(),
            api.digestLatest().catch(() => null),
            api.resources().catch(() => null),
          ])
          setSnapshot(value)
          setLatestDigest(scheduledDigest)
          setResources(resourceState)
          setSelectedId(current => value.projects.some(project => project.id === current)
            ? current
            : (value.projects[0]?.id ?? null))
          setError(null)
        } catch (cause) {
          setError(String(cause?.message ?? cause))
        } finally {
          if (!silent) setBusy(false)
        }
      }, [api])

      React.useEffect(() => {
        refresh()
        const timer = setInterval(() => refresh(true), 5000)
        return () => clearInterval(timer)
      }, [refresh])

      const run = React.useCallback(async (action) => {
        setBusy(true)
        setError(null)
        try {
          const result = await action()
          await refresh(true)
          return result
        } catch (cause) {
          setError(String(cause?.message ?? cause))
          return null
        } finally {
          setBusy(false)
        }
      }, [refresh])

      const selectedProject = snapshot?.projects.find(project => project.id === selectedId) ?? null
      const cards = snapshot?.cards.filter(card => card.projectId === selectedId && !card.archivedAt) ?? []
      const byStatus = Object.fromEntries(COLUMNS.map(column => [
        column.id,
        cards.filter(card => card.status === column.id),
      ]))

      const sendStewardText = React.useCallback(async text => {
        const value = String(text ?? '').trim()
        if (!value) return
        setStewardInput('')
        setStewardMessages(messages => [...messages, { role: 'user', text: value }])
        setBusy(true)
        setError(null)
        try {
          const result = await api.steward(value, selectedProject?.id)
          setStewardMessages(messages => [...messages, {
            role: 'steward',
            text: result?.reply ?? '完成',
          }])
          await refresh(true)
        } catch (cause) {
          const message = String(cause?.message ?? cause)
          setStewardMessages(messages => [...messages, { role: 'error', text: message }])
          setError(message)
        } finally {
          setBusy(false)
        }
      }, [api, refresh, selectedProject])
      const sendSteward = () => sendStewardText(stewardInput)

      React.useEffect(() => {
        const element = stewardListRef.current
        if (element) element.scrollTop = element.scrollHeight
      }, [stewardMessages])

      const createProject = async () => {
        const cwd = projectDraft.cwd.trim()
        const acceptance = projectDraft.acceptance.trim()
        const project = await run(() => api.createProject({
          name: projectDraft.name.trim(),
          ...(cwd ? { repo: cwd, cwd } : {}),
          ...(acceptance ? { acceptance: [{ id: 'a1', criteria: acceptance }] } : {}),
          models: {
            planner: 'deepseek-account/deepseek-v4-pro',
            executor: 'deepseek-account/deepseek-flash',
            visual: null,
          },
          kind: projectDraft.kind,
          visibility: projectDraft.visibility,
          adapter: projectDraft.kind === 'manual' ? 'manual' : 'dsh',
        }))
        if (project) {
          setSelectedId(project.id)
          setShowProjectForm(false)
          setProjectDraft({ name: '', cwd: '', acceptance: '', kind: 'agent', visibility: 'normal' })
        }
      }

      const createCard = async () => {
        if (!selectedProject) return
        const acceptanceText = cardDraft.acceptance.trim()
        const card = await run(() => api.createCard({
          projectId: selectedProject.id,
          title: cardDraft.title.trim(),
          requirement: cardDraft.requirement.trim(),
          acceptance: acceptanceText
            ? [{ id: 'a1', criteria: acceptanceText }]
            : [],
        }))
        if (card) {
          setShowCardForm(false)
          setCardDraft({ title: '', requirement: '', acceptance: '' })
        }
      }

      return h('div', { style: S.page },
        h('div', { style: S.row },
          h('h1', { style: S.title }, '项目工作台'),
          h('span', { style: S.small }, 'Phase 1 · 本地'),
          resources
            ? h('span', {
                style: {
                  ...S.small,
                  ...(resources.decision?.level === 'ok'
                    ? {}
                    : { color: 'var(--dsw-alias-text-error, #b42318)' }),
                },
                title: (resources.decision?.triggers ?? []).map(item => `${item.metric}=${item.value}`).join(' '),
              }, `资源 ${resources.decision?.level ?? 'unknown'}`)
            : null,
          busy ? h('span', { style: S.small }, '处理中…') : null,
          h('span', { style: { flex: 1 } }),
          h(Button, { onClick: () => refresh(), disabled: busy }, '刷新'),
          h(Button, { onClick: () => setShowSteward(value => !value), disabled: busy }, showSteward ? '收起管家' : '管家'),
          h(Button, {
            onClick: async () => {
              const result = await run(() => api.digestRun())
              if (result?.digest) setLatestDigest(result.digest)
              else if (result?.reason) setError(`日报未生成：${result.reason}`)
            },
            disabled: busy,
          }, '日报'),
          h(Button, {
            onClick: async () => {
              const result = await run(() => api.ensureSteward())
              if (result?.sessionId) api.openSession(result.sessionId)
            },
            disabled: busy,
          }, '联系管家'),
          h(Button, {
            onClick: async () => {
              const result = await run(() => api.ensureSupervisor())
              if (result?.sessionId) api.openSession(result.sessionId)
            },
            disabled: busy,
          }, '独立审核'),
          h(Button, { onClick: () => setShowProjectForm(value => !value), disabled: busy }, '＋ 新建项目')),
        error ? h('div', { style: S.error, role: 'alert' }, error) : null,

        latestDigest
          ? h('div', { style: S.panel },
              h('div', { style: { ...S.row, justifyContent: 'space-between' } },
                h('strong', { style: { fontSize: '14px' } }, '今日日报'),
                h(Button, { onClick: () => setLatestDigest(null) }, '收起')),
              h('pre', {
                style: {
                  whiteSpace: 'pre-wrap',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  margin: '8px 0 0',
                  opacity: 0.9,
                },
              }, latestDigest.text))
          : null,

        showProjectForm
          ? h('div', { style: S.panel },
              h('div', { style: S.formRow },
                h(Field, { label: '项目名' },
                  h('input', {
                    style: S.input,
                    value: projectDraft.name,
                    placeholder: '例如：热点追踪',
                    onChange: event => setProjectDraft({ ...projectDraft, name: event.target.value }),
                  })),
                h(Field, { label: '项目目录' },
                  h('input', {
                    style: { ...S.input, minWidth: '260px' },
                    value: projectDraft.cwd,
                    placeholder: '/Users/you/project',
                    onChange: event => setProjectDraft({ ...projectDraft, cwd: event.target.value }),
                  })),
                h(Field, { label: 'kind' },
                  h('select', {
                    style: S.input,
                    value: projectDraft.kind,
                    onChange: event => setProjectDraft({ ...projectDraft, kind: event.target.value }),
                  }, h('option', { value: 'agent' }, 'agent'), h('option', { value: 'hybrid' }, 'hybrid'), h('option', { value: 'manual' }, 'manual'))),
                h(Field, { label: 'visibility' },
                  h('select', {
                    style: S.input,
                    value: projectDraft.visibility,
                    onChange: event => setProjectDraft({ ...projectDraft, visibility: event.target.value }),
                  }, h('option', { value: 'normal' }, 'normal'), h('option', { value: 'masked' }, 'masked'), h('option', { value: 'muted' }, 'muted'))),
                h(Field, { label: '项目验收标准（一行，可选）' },
                  h('input', {
                    style: { ...S.input, minWidth: '260px' },
                    value: projectDraft.acceptance,
                    placeholder: '例如：功能通过测试且 Review 通过',
                    onChange: event => setProjectDraft({ ...projectDraft, acceptance: event.target.value }),
                  })),
                h(Button, {
                  primary: true,
                  disabled: busy || projectDraft.name.trim().length === 0,
                  onClick: createProject,
                }, '创建项目')))
          : null,

        snapshot
          ? h('div', { style: S.tabs },
              snapshot.projects.filter(project => project.visibility !== 'masked').map(project => h('button', {
                key: project.id,
                type: 'button',
                onClick: () => setSelectedId(project.id),
                style: { ...S.tab, ...(project.id === selectedId ? S.tabActive : {}) },
              }, `${project.name} · ${project.work?.total ?? 0}`)))
          : h('div', { style: S.muted, role: 'status' }, '读取中…'),

        !snapshot
          ? null
          : !selectedProject
            ? h('div', { style: S.panel },
                h('div', { style: { fontSize: '14px', marginBottom: '6px' } }, '还没有项目'),
                h('div', { style: S.muted }, '点右上角「＋ 新建项目」开始。'))
            : h('div', null,
                h('div', { style: { ...S.row, marginTop: '12px' } },
                  h('strong', { style: { fontSize: '16px' } }, selectedProject.name),
                  h('span', { style: S.small }, selectedProject.state),
                  h('span', { style: S.small }, selectedProject.visibility),
                  h('span', { style: { flex: 1 } }),
                  selectedProject.mainSessionId
                    ? h(Button, {
                        onClick: () => api.openSession(selectedProject.mainSessionId),
                      }, '打开主会话')
                    : null,
                  h(Button, { onClick: () => setShowCardForm(value => !value), disabled: busy }, '＋ 新建卡片'),
                  h(Button, {
                    disabled: busy,
                    onClick: () => run(() => selectedProject.state === 'paused'
                      ? api.resume(selectedProject.id)
                      : api.pause(selectedProject.id)),
                  }, selectedProject.state === 'paused' ? '恢复' : '暂停')),
                h('div', { style: { ...S.row, marginTop: '6px' } },
                  COLUMNS.map(column => h('span', { key: column.id, style: S.small },
                    `${column.label} ${selectedProject.work?.[column.id] ?? 0}`))),
                h('div', { style: S.small },
                  '卡片操作会触发真实 Agent；也可以直接在下方管家指令台用自然语言/命令操作。'),

                showCardForm
                  ? h('div', { style: S.panel },
                      h('div', { style: { display: 'grid', gap: '8px' } },
                        h(Field, { label: '标题' },
                          h('input', {
                            style: S.input,
                            value: cardDraft.title,
                            onChange: event => setCardDraft({ ...cardDraft, title: event.target.value }),
                          })),
                        h(Field, { label: '需求' },
                          h('textarea', {
                            style: { ...S.input, minHeight: '64px', resize: 'vertical' },
                            value: cardDraft.requirement,
                            onChange: event => setCardDraft({ ...cardDraft, requirement: event.target.value }),
                          })),
                        h(Field, { label: '验收标准（一行）' },
                          h('input', {
                            style: S.input,
                            value: cardDraft.acceptance,
                            onChange: event => setCardDraft({ ...cardDraft, acceptance: event.target.value }),
                          })),
                        h('div', { style: S.row },
                          h(Button, {
                            primary: true,
                            disabled: busy || cardDraft.title.trim().length === 0,
                            onClick: createCard,
                          }, '创建卡片'),
                          h(Button, { onClick: () => setShowCardForm(false) }, '取消'))))
                  : null,

                h('div', { style: { overflowX: 'auto' } },
                  h('div', { style: S.board },
                    COLUMNS.map(column => h('section', { key: column.id, style: S.column },
                      h('div', { style: { ...S.row, justifyContent: 'space-between' } },
                        h('strong', { style: { fontSize: '13px' } }, column.label),
                        h('span', { style: S.small }, String(byStatus[column.id].length))),
                      byStatus[column.id].length === 0
                        ? h('div', { style: { ...S.muted, marginTop: '10px' } }, '暂无')
                        : byStatus[column.id].map(card => h(CardView, {
                            key: card.id,
                            card,
                            api,
                            run,
                            busy,
                          }))))))),

        showSteward
          ? h('div', { style: S.stewardPanel },
              h('div', { style: { ...S.row, justifyContent: 'space-between' } },
                h('strong', { style: { fontSize: '14px' } }, '管家指令台'),
                h(Button, { onClick: () => setShowSteward(false) }, '收起')),
              h('div', { style: S.small },
                `输入命令（/status、/digest、/dispatch、/accept…，/help 查看全部）；简短的：状态 / 日报 / 派单 / 验收。目标项目：${selectedProject ? selectedProject.name : '自动（第一个可见项目）'}`),
              h('div', { style: S.stewardMessages, 'aria-live': 'polite', ref: stewardListRef },
                stewardMessages.map((message, index) => h('div', {
                  key: `${index}-${message.role}`,
                  style: {
                    ...S.bubble,
                    ...(message.role === 'user'
                      ? S.bubbleUser
                      : message.role === 'error'
                        ? S.bubbleError
                        : S.bubbleSteward),
                  },
                }, message.text))),
              h('div', { style: S.formRow },
                h('input', {
                  style: { ...S.input, flex: 1, minWidth: '240px' },
                  value: stewardInput,
                  placeholder: '和管家说：状态 / 日报 / 派单',
                  'aria-label': '管家指令',
                  onChange: event => setStewardInput(event.target.value),
                  onKeyDown: event => {
                    const composing = event.nativeEvent?.isComposing ?? event.isComposing
                    if (event.key === 'Enter' && !event.shiftKey && !composing) {
                      event.preventDefault()
                      sendSteward()
                    }
                  },
                }),
                h(Button, {
                  primary: true,
                  disabled: busy || stewardInput.trim().length === 0,
                  onClick: sendSteward,
                }, '发送')),
              h('div', { style: { ...S.row, marginTop: '8px' } },
                ['/status', '/digest', '/cards', '/audit', '/accept', '/help'].map(command => h(Button, {
                  key: command,
                  disabled: busy,
                  onClick: () => sendStewardText(command),
                }, command))))
          : null
      )
    }

    function createApi(ctx) {
      let uiWorkspace = null
      ctx.inject?.(['uiWorkspace'], scope => {
        uiWorkspace = scope.uiWorkspace
      })
      async function call(method, payload = {}) {
        const result = await ctx.connection.rpc.call('/api', 'project-workbench', { method, payload })
        if (!result || result.ok !== true) {
          const error = new Error(result?.error?.message ?? 'project-workbench RPC failed')
          error.code = result?.error?.code ?? 'workbench/rpc-failed'
          error.details = result?.error?.details ?? {}
          throw error
        }
        return result.value
      }
      return {
        state: () => call('state.get'),
        createProject: project => call('project.create', { project }),
        createCard: card => call('card.create', card),
        dispatch: cardId => call('card.dispatch', { cardId }),
        accept: (cardId, note) => call('card.accept', { cardId, note: String(note ?? '').trim() || 'UI 验收' }),
        reject: (cardId, note) => call('card.reject', { cardId, note }),
        cancel: (cardId, mode) => call('card.cancel', { cardId, mode, note: 'UI 取消' }),
        pause: projectId => call('project.pause', { projectId }),
        resume: projectId => call('project.resume', { projectId }),
        steward: (text, projectId) => call('steward.command', { text, projectId }),
        ensureSteward: () => call('steward.session'),
        ensureSupervisor: () => call('supervisor.session'),
        digestLatest: () => call('digest.latest'),
        digestRun: () => call('digest.run'),
        resources: () => call('resources.get'),
        digestList: () => call('digest.list'),
        openSession: sessionId => uiWorkspace?.openSession?.(sessionId),
      }
    }

    exports.name = 'project-workbench-client'
    exports.inject = ['slots', 'connection']
    exports.apply = function apply(ctx) {
      const api = createApi(ctx)
      ctx.effect(() => {
        const stopMain = ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_KEY,
        }, () => h(WorkbenchPanel, { api })))

        const stopSidebar = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_KEY,
          order: 20,
          label: () => '项目工作台',
        }, WorkbenchIcon))

        return () => {
          stopSidebar?.()
          stopMain?.()
        }
      }, 'project-workbench: panel')
    }

    return module.exports
  },
})
