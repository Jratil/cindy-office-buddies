// Opening a task or a conversation in Cindy, from any part of the office's page.

/** The address of a task or conversation, as Cindy opens it, at one of its messages (`message`: its clientId) or where it was; '' for anything else. */
export function sessionUrl(target, message = '') {
  const id = target && (target.taskId || target.sessionId);
  const query = Object.entries({ message, device: target?.deviceId }).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return id ? `cindy://session/${encodeURIComponent(id)}${query && `?${query}`}` : '';
}

/** Whether bridge.openLink says the link was followed; it may answer with nothing. */
export const followed = (r) => r !== false && !(r && typeof r === 'object' && (r.isError || r.ok === false));

/**
 * Has the logic page open `target`: { ok, error, fallback }. A conversation a buddy has in a group or IM chat is the buddy's to Cindy, which opens
 * none of those for a plugin by its id, but follows a link to it from the page in its sidebar (bridge.openLink). Where that is not to be had the
 * buddy's chat with the owner opens instead: `fallback` is 'companion'.
 */
export async function openTarget(bridge, target) {
  const byLink = Boolean(target.kind === 'session' && target.fallbackCompanionId) && typeof bridge.openLink === 'function';
  const r = await bridge.request('open', { target: byLink ? { ...target, byLink } : target });
  if (!r || r.error !== 'BY_LINK') return r;
  return followed(await bridge.openLink(sessionUrl(target))) ? { ok: true } : bridge.request('open', { target });
}
