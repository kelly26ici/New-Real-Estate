export const workspace = {
  eyebrow: "Acquisitions desk",
  title: "Operator console",
  intro: "The pipeline as an operator works it: cards move between stages, and every change is written down.",
  ops: {
    paletteButton: "Commands",
  },
  palette: {
    label: "Console commands",
  },
  board: {
    emptyColumn: "Nothing here yet.",
    moveTo: "Move this lead to",
    loading: "Loading the pipeline…",
    /** Read the pipeline failed. Not "no leads" — a refusal and an empty board are never alike. */
    errorTitle: "We couldn't load the pipeline",
    errorHint: "The pipeline server did not answer. Nothing here is a result.",
    /** 401: the session is gone. Say so, rather than showing an empty board. */
    signedOutTitle: "Sign in to see the pipeline",
    signedOutHint: "A lead is a person's contact details, so the board needs your session.",
  },
  stages: {
    new: "New",
    contacted: "Contacted",
    qualified: "Qualified",
    offer: "Offer",
    closed: "Closed",
  },
  feed: {
    title: "Activity",
    count: "{n} entries",
    empty: "No changes recorded yet.",
    captured: "{name} was captured",
    move: "Moved {name} to {stage}",
    /** Read the entries failed. Not "nothing happened" — a refusal and an empty log are never alike. */
    errorTitle: "We couldn't read the activity",
    errorHint: "The pipeline server did not answer. Nothing here is a result.",
    /** A lead whose entries could not be read. Saying so is the difference between an incomplete log and a complete one. */
    incomplete: "Entries for {names} could not be read.",
    loading: "Reading the activity…",
  },
  actions: {
    refresh: "Refresh the pipeline",
  },
};