// Opening a task or a conversation in Cindy, from any part of the office's page.

/** The address of a task or conversation, as Cindy opens it; '' for anything else. */
export function sessionUrl(target) {
  const id = target && (target.taskId || target.sessionId);
  return id ? `cindy://session/${encodeURIComponent(id)}${target.deviceId ? `?device=${encodeURIComponent(target.deviceId)}` : ''}` : '';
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
