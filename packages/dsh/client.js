/**
 * project-workbench DSH Phase 0 spike (client half).
 *
 * Plain JS on purpose: no build step for the spike. React comes from the DSH
 * client module table via the loader `require`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-project-workbench',
  factory: (require) => {
    const React = require('react')
    const module = { exports: {} }
    const exports = module.exports

    const PANEL_KEY = 'project-workbench'

    function WorkbenchIcon({ size = 16 } = {}) {
      return React.createElement('svg', {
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
      React.createElement('rect', { x: 1.8, y: 2.6, width: 3.4, height: 10.8, rx: 1 }),
      React.createElement('rect', { x: 6.3, y: 2.6, width: 3.4, height: 6.6, rx: 1 }),
      React.createElement('rect', { x: 10.8, y: 2.6, width: 3.4, height: 8.6, rx: 1 }))
    }

    function WorkbenchPanel({ api }) {
      const [state, setState] = React.useState({ status: 'idle' })
      const [diag, setDiag] = React.useState({ status: 'idle' })
      const ping = React.useCallback(async () => {
        setState({ status: 'running' })
        try {
          const value = await api.ping()
          setState({ status: 'ok', value })
        } catch (error) {
          setState({ status: 'error', message: String(error?.message ?? error) })
        }
      }, [api])
      const checkDiag = React.useCallback(async () => {
        setDiag({ status: 'running' })
        try {
          const value = await api.diag()
          setDiag({ status: 'ok', value })
        } catch (error) {
          setDiag({ status: 'error', message: String(error?.message ?? error) })
        }
      }, [api])

      return React.createElement('div', {
        style: {
          padding: '28px 32px',
          maxWidth: '920px',
          margin: '0 auto',
          color: 'var(--dsw-alias-text-primary, inherit)',
          fontFamily: 'var(--dsh-font-family-sans, sans-serif)',
        },
      },
      React.createElement('h1', { style: { fontSize: '24px', margin: '0 0 8px' } }, '项目工作台'),
      React.createElement('p', { style: { margin: '0 0 24px', opacity: 0.75 } },
        'Phase 0 契约 spike：主面板 + 侧栏入口 + Host RPC + workbench_ping 工具。'),
      React.createElement('div', {
        style: {
          border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.25))',
          borderRadius: '12px',
          padding: '20px',
          display: 'grid',
          gap: '12px',
        },
      },
      React.createElement('div', { style: { fontWeight: 600 } }, 'Host RPC'),
      React.createElement('button', {
        type: 'button',
        onClick: ping,
        disabled: state.status === 'running',
        style: {
          justifySelf: 'start',
          padding: '8px 14px',
          borderRadius: '8px',
          border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
          background: 'var(--dsw-alias-bg-layer-1, transparent)',
          color: 'inherit',
          cursor: state.status === 'running' ? 'wait' : 'pointer',
        },
      }, state.status === 'running' ? '测试中…' : '测试 Host RPC'),
      state.status === 'ok'
        ? React.createElement('pre', {
            style: {
              margin: 0,
              padding: '12px',
              borderRadius: '8px',
              background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))',
              overflow: 'auto',
              fontSize: '12px',
            },
          }, JSON.stringify(state.value, null, 2))
        : null,
      state.status === 'error'
        ? React.createElement('div', { style: { color: 'var(--dsw-alias-text-error, #b42318)' } }, state.message)
        : null,
      React.createElement('div', { style: { height: '1px', background: 'var(--dsw-alias-separator, rgba(127,127,127,.2))' } }),
      React.createElement('div', { style: { fontWeight: 600 } }, 'DSH 能力矩阵'),
      React.createElement('button', {
        type: 'button',
        onClick: checkDiag,
        disabled: diag.status === 'running',
        style: {
          justifySelf: 'start',
          padding: '8px 14px',
          borderRadius: '8px',
          border: '1px solid var(--dsw-alias-separator, rgba(127,127,127,.3))',
          background: 'var(--dsw-alias-bg-layer-1, transparent)',
          color: 'inherit',
          cursor: diag.status === 'running' ? 'wait' : 'pointer',
        },
      }, diag.status === 'running' ? '检查中…' : '检查 DSH 能力'),
      diag.status === 'ok'
        ? React.createElement('pre', {
            style: {
              margin: 0,
              padding: '12px',
              borderRadius: '8px',
              background: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08))',
              overflow: 'auto',
              fontSize: '12px',
            },
          }, JSON.stringify(diag.value, null, 2))
        : null,
      diag.status === 'error'
        ? React.createElement('div', { style: { color: 'var(--dsw-alias-text-error, #b42318)' } }, diag.message)
        : null),
      React.createElement('p', { style: { marginTop: '20px', fontSize: '12px', opacity: 0.6 } },
        'Phase 1 将替换为项目 tabs、四列看板、管家指令台、supervisor 与 digest。'))
    }

    function createApi(ctx) {
      return {
        async ping() {
          const result = await ctx.connection.rpc.call('/api', 'project-workbench', {
            method: 'ping',
            payload: {},
          })
          if (!result || result.ok !== true) {
            throw new Error(result?.error?.message ?? 'project-workbench RPC failed')
          }
          return result.value
        },
        async diag() {
          const result = await ctx.connection.rpc.call('/api', 'project-workbench', {
            method: 'diag',
            payload: {},
          })
          if (!result || result.ok !== true) {
            throw new Error(result?.error?.message ?? 'project-workbench diag failed')
          }
          return result.value
        },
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
        }, () => React.createElement(WorkbenchPanel, { api })))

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
