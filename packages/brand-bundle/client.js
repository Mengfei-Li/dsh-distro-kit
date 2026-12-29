window.__ModuleLoader__.load({
  id: '@dsh-distro-kit/brand-bundle',
  factory(require) {
    const brand = /* brand data */ null
    const { createElement: h } = require('react')

    function Mark({ size, className }) {
      return h('picture', { style: { display: 'inline-flex' } },
        brand.logoDark && h('source', { media: '(prefers-color-scheme: dark)', srcSet: brand.logoDark }),
        h('img', {
          className,
          src: brand.logo,
          alt: '',
          width: size,
          height: size,
          style: { objectFit: 'contain' },
        }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const { slots } = ctx
        for (const [name, component] of [
          ['sidebar.brand.mark', Mark],
          ['sidebar.brand.name', () => h('span', null, brand.name)],
          ['conversation.hero.brand.mark', Mark],
          ['conversation.hero.headline', () => h('span', null, brand.slogan ?? brand.name)],
        ]) {
          slots.inject(name, () => slots.register({ name }, component))
        }
        const frame = 'conversation.hero.frame'
        slots.inject(frame, () => slots.register({ name: frame, id: 'distro-brand' }, ({ children }) => children))
      },
    }
  },
})