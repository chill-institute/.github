# Designing for chill.institute

The [product vision](./VISION.md) sets the order: help people find something,
choose a result and send it to put.io. Give each step a clear next action.
After a transfer, say what happened and where to find it.

## Make comparison easy

- Keep the details people compare in a consistent order. In search results,
  align names, sizes and seed counts. Keep the action beside its result.
- When people browse, let artwork lead. Keep titles readable without the image.
- Use whitespace to group related information and thin borders to separate
  neighbors. Reserve cards for things that can be selected independently.
- Adapt to the medium. A wide table, a compact mobile card and a terminal row
  can present the same information in different ways. Preserve native controls,
  keyboard conventions and user font settings.

## Visual identity

Use quiet stone and paper surfaces, crisp 1px edges and compact controls.
Set interface and body text in Metric and titles in regular Family where those
fonts are available and licensed. Let spacing and type establish hierarchy.

| Accent | Meaning |
| --- | --- |
| Amber | Ratings and stars |
| Green | Successful transfers and follow-up actions on put.io |
| Red | Errors and destructive actions |
| Hot pink and purple | Brand artwork and occasional highlights outside product controls |

Pair color with words or a recognizable symbol. Aim for at least 4.5:1 contrast
for text and 3:1 for icons, focus indicators and necessary control boundaries
against their actual backgrounds. Check both themes and keyboard navigation.

## Feedback

Keep controls in place as data arrives. A pressed button can move like a stamp;
the result of the action should stay visible after the motion ends. Respect
reduced motion preferences.

Distinguish an empty result from a failed request. If filters hide matches,
offer to clear them. If the search failed, offer to retry. Keep the query in
both cases.

## Voice

Write as one person running a useful service. Use lowercase labels such as
“send to put.io” and sentence case for longer headings. Use chill.institute and
put.io in lowercase. Describe each service's role clearly.

Keep public posts short, lowercase and in the first person singular. Open news
with “dear folks”. The cowboy is the signature emoji. Use it sparingly. In an
outage, say what broke, give a workaround when available and apologize once.

Use personality where it helps distinguish states. In search, the cowboy marks
no matches and the raised eyebrow means filters hid the results. Always include
the explanation in text.

For web tokens, components and exact interaction states, see the
[web design guide](https://github.com/chill-institute/chill-web/blob/main/DESIGN.md).
