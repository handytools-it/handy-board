# Your own elements

A plugin adds new kinds of elements to the board: a risk card, a metric, an order from your own system. It has the fields you choose and looks the way you describe. People place it from the toolbar and fill it in like a card. Programs and agents work with it through the [API](API.md) and MCP.

A plugin is one JSON file. It describes fields and looks and **holds no code**. That is on purpose: code from a plugin would run with the rights of everybody on the board. Behaviour goes into a program of your own that talks to the API, see [Making it do something](#making-it-do-something).

## Install

Settings, **Plugins**, **Add a plugin from a file**. Only the owner of the server, or somebody whose role allows it, can do it. Try one of the examples: [risk.json](../examples/plugins/risk.json) or [metric.json](../examples/plugins/metric.json).

Adding a file with the same `id` again updates the plugin, also on elements that are already on boards. Removing a plugin removes no elements: they show as a plain box with their content, and come back when the plugin is installed again. A board opened before the change needs a reload to show a new look.

## The smallest plugin

```json
{
  "handyboard_plugin": 1,
  "id": "acme",
  "name": "Acme",
  "version": "1.0.0",
  "elements": [
    {
      "id": "order", "name": "Order", "icon": "📦", "w": 240, "h": 110, "color": "white",
      "fields": [
        { "id": "amount", "label": "Amount", "type": "number", "unit": "EUR" },
        { "id": "state", "label": "State", "type": "select", "options": [
          { "id": "open", "label": "Open", "color": "yellow" }, { "id": "sent", "label": "Sent", "color": "green" } ] }
      ],
      "look": [
        { "draw": "rect", "radius": 6, "fill": "$color", "stroke": "gray" },
        { "draw": "text", "text": "{{text}}", "size": 17, "bold": true, "lines": 2 },
        { "draw": "text", "text": "{{amount}}", "size": 14 },
        { "draw": "tags", "y": "100%-30", "field": "state", "fill": { "by": "state" } }
      ]
    }
  ]
}
```

The full name of this element is `acme.order`. Ids use small letters, digits and dashes, up to 40. Ids of fields start with a letter, use `_` instead of dashes, and cannot be `text` or `key`. A text that people read can be one string or two versions: `{ "pl": "Zamówienie", "en": "Order" }`.

For the plugin: `about`, `author`, `license`, `homepage`. For an element: `about` (shown as a hint), `title` (label of the title in the form), `color` (starting colour; with it people can also change the colour), `buttons`.

## Fields

Every element has a title, called `text`. It is the one that search and lists show. Add your own next to it:

| `type` | Value in the API | Also |
| --- | --- | --- |
| `text`, `long` | text | |
| `number` | number | `min`, `max`, `unit` |
| `date` | `"2027-01-31"` | |
| `link` | http or https address | |
| `check` | `true` or `false` | |
| `select` | `id` of an option | `options`: `id`, `label`, `color` |
| `tags` | list of texts | up to 12, each up to 40 characters; more is cut off |

`default` is the value of a new element.

## Looks

`look` is a list of blocks painted one over another, from the first to the last.

| `draw` | What it paints | Its own settings |
| --- | --- | --- |
| `rect`, `ellipse` | A box, the whole element when no size is given | `radius`, `fill`, `stroke`, `width`, `dash` |
| `text` | Text with values: `"{{amount}} for {{text}}"` | `size`, `lines` (default 1, the rest is cut with …), `bold`, `italic`, `font` (`sans`, `hand`, `mono`), `color`, `align`, `strike` |
| `bar` | Progress of a number from `min` to `max` of its field | `field`, `max`, `fill`, `back` |
| `tags` | Labels: a `tags` field or a chosen option | `field`, `fill`, `color` |
| `line` | A line to `x2`, `y2` | `stroke`, `width`, `dash` |
| `path` | Your own drawing on a 100 by 100 grid, stretched over the block | `d` with the commands `M L H V C Q Z` in capitals, `fill`, `stroke` |

**Place.** `x`, `y`, `w`, `h` are numbers, shares or both: `12`, `"50%"`, `"100%-24"`. People can resize an element, so tie things to the edges with percent. A text, bar or row of tags without `y` goes under the previous one.

**Colour.** A palette name (`yellow`, `orange`, `coral`, `red`, `pink`, `violet`, `blue`, `teal`, `green`, `lime`, `gray`, `white`, `ink`), `#hex`, `none`, or `"$color"` for the colour people picked. A colour can follow a field: `{ "by": "state" }` takes it from the chosen option, `{ "by": "state", "map": { "open": "red" }, "else": "gray" }` from your own list.

**Only sometimes.** `"when": "amount"` paints a block only when the field is filled in. More exact: `{ "field": "state", "is": "open" }`, `not`, `over`, `under`. `strike` takes the same and crosses the text out.

`{{key}}` is the element's key in another system, see [the API](API.md#keeping-a-board-in-step-with-another-system).

The same description paints the board, the exports to SVG, PNG and PDF, and the pictures agents see.

## Using it from a program

```bash
curl "$BOARD/api/v1/boards/BOARD_ID/elements" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"elements":[{"type":"custom","element":"acme.order","text":"Order 1042","data":{"amount":250,"state":"open"}}]}'
```

Send only the fields that change; `null` clears one. A wrong value is refused with a sentence that says what is allowed. `GET /api/v1/custom-elements` lists what is installed. A custom element also works in `PUT …/sync`.

## Making it do something

Give the element buttons:

```json
"buttons": [{ "id": "ship", "label": "Ship it" }]
```

They appear in the bar over a selected element for people who can edit. Pressing one sends nothing by itself. It is recorded on the element, and your program sees it as a change, through a webhook or by asking for changes. Only the last press is kept: several quick presses may reach you as one, so do not use a button to count.

```json
{ "change": "updated", "fields": ["button"], "by": "Ola", "element": { "type": "custom", "element": "acme.order", "button": { "id": "ship", "at": 1799746200000, "by": "Ola" } } }
```

React only to a `button.at` newer than the last one you handled. The outer `by` is written by the server and names whoever changed the element last, usually the person who pressed. The name and time inside `button` come from a browser, so do not treat them as proof. Do the work, then write the result back to the element, for example `{ "data": { "state": "sent" } }`. Everybody sees it at once.

## Sharing a plugin

It is one file, so send it, or keep it in a repository. Put your licence in `license`. Use your own words, drawings and names; do not copy the look or the logo of another product.
