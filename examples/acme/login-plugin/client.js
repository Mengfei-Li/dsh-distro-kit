window.__ModuleLoader__.load({
  id: '@acme/login-demo',
  factory(require) {
    const { createElement: h, useEffect, useRef, useState } = require('react')
    const feature = 'acme-login-demo'
    const ref = 'acme_KITTRIAL_DEMO_KEY'
    const route = { provider: 'acme-login-demo', model: 'acme-demo-chat' }
    const strings = {
      zh: { login: '登录演示账号', logout: '退出演示账号', wait: '正在读取演示凭据…' },
      en: { login: 'Sign in to demo account', logout: 'Sign out of demo account', wait: 'Checking demo credentials…' },
    }
    const button = { padding: '6px 12px', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 8, color: 'inherit', background: 'var(--dsw-alias-bg-layer-2)' }

    function unwrap(result) {
      if (!result.ok) throw new Error(result.error.message)
      return result.value
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.credentials', 'remote.settings'],
      apply(ctx) {
        const { credentials, settings } = ctx.remote
        ctx.effect(() => ctx.locale.register(feature, strings))
        function Login({ t }) {
          const [signedIn, setSignedIn] = useState(null)
          const [busy, setBusy] = useState(false)
          const [error, setError] = useState('')
          const dialog = useRef(null)

          useEffect(() => {
            let active = true
            credentials.describe([ref]).then(unwrap).then(info => {
              if (active) setSignedIn(info[ref].configured)
            }).catch(reason => {
              if (active) { setError(reason.message); setSignedIn(false) }
            })
            return () => { active = false }
          }, [])
          useEffect(() => { dialog.current?.showModal() }, [signedIn])

          async function toggle() {
            setBusy(true)
            setError('')
            try {
              if (signedIn) {
                unwrap(await credentials.unset(ref))
              } else {
                unwrap(await settings.mutate('llm-pi-ai', [{
                  op: 'set', path: ['providers', route.provider], value: {
                    api: 'openai-completions', baseURL: 'http://127.0.0.1:18763/v1',
                    apiKeyEnv: ref, displayName: 'acme Demo', models: [{ id: route.model, name: 'acme Demo Chat' }],
                  },
                }], undefined))
                unwrap(await settings.mutate('agent-default-model', [
                  { op: 'set', path: ['provider'], value: route.provider },
                  { op: 'set', path: ['model'], value: route.model },
                  { op: 'unset', path: ['reasoningEffort'] },
                ], undefined))
                unwrap(await credentials.set(ref, 'local-demo-only'))
              }
              setSignedIn(!signedIn)
            } catch (reason) {
              setError(reason.message)
            } finally {
              setBusy(false)
            }
          }

          const notice = error && h('p', { role: 'alert' }, error)
          if (signedIn) return h('div', { style: { padding: '4px 12px', textAlign: 'right' } },
            notice, h('button', { style: button, onClick: toggle, disabled: busy }, t('logout')))
          return h('dialog', {
            ref: dialog, onCancel: event => event.preventDefault(), 'aria-label': t('login'),
            style: { margin: 'auto', padding: 24, borderRadius: 12, border: button.border, color: 'inherit', background: button.background },
          }, notice, signedIn === null ? h('p', { role: 'status' }, t('wait'))
            : h('button', { style: button, onClick: toggle, disabled: busy, autoFocus: true }, t('login')))
        }
        ctx.slots.inject('shell.bottom', () => ctx.slots.register({ name: 'shell.bottom', locale: feature }, Login))
      },
    }
  },
})
