import type { Context } from '@deepseek-ai/cordis'
import { MODE } from './chat-mode'

/** One user-selected assignment, using the same result delivery as subagent_codex. */
export function registerCodexDelegation(ctx: Context, provider: string) {
  ctx.inject?.(['commands', 'agentPresets'], scoped => {
    if (typeof scoped.commands.register !== 'function' || typeof scoped.subagents.startActivation !== 'function') {
      scoped.logger.warn('Codex: API di delega non disponibili in questa versione di Harness.')
      return
    }
    scoped.commands.register({
      name: 'codex',
      description: 'Delega un incarico a Codex. Aggiungi i file del progetto con @.',
      input: { hint: '<incarico, contesto e riferimenti @file>' },
      async handler({ agent, rawInput, signal }) {
        if (scoped.agentPresets.composedPreset(agent.ctx) === MODE) {
          return { kind: 'error', text: 'Questa chat usa già Codex. Usa /codex in una chat Standard o PTC.' }
        }
        const task = rawInput.trim()
        if (!task) {
          return { kind: 'error', text: 'Scrivi un incarico dopo /codex. Puoi aggiungere dettagli e scegliere file con @.' }
        }

        const activation = await scoped.subagents.startActivation({
          parent: agent,
          provider,
          label: task.replace(/\s+/g, ' ').slice(0, 100),
          prompt: [{
            type: 'text',
            text: 'Incarico esplicito dall’utente. I riferimenti @file indicano file del progetto da consultare quando pertinenti.\n\n' + task,
          }],
          signal,
          delivery: 'parent',
        })
        return { kind: 'success', text: `Incarico inviato a Codex (${activation.name}).` }
      },
    })
  })
}
