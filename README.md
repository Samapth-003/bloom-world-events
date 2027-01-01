# Bloom World Events

Function 24 of Bloom, a set of separate tools for Indian markets. This one works entirely on its own.

Wars and attacks such as those around the Strait of Hormuz and the Red Sea move crude oil. This tool shows what happened, what crude did afterwards, and what crude has meant for Indian shares, banks and the rupee.

## What it does

- Latest headlines on the Houthis, Iran, oil supply and sanctions, each linked to its story
- Brent in dollars and rupees, with the date of every price
- What Brent did 1, 5 and 20 trading days after 14 events since 2019, beside its ordinary moves
- The link between crude, Indian shares and the rupee since 2007, and how it has changed
- Bank Nifty and 12 other groups that a crude rise touches, and why
- Each company's measured link to crude, from share prices you load
- What published studies by Reserve Bank staff say a crude rise does to inflation and the current account
- Alerts on Brent, the rupee and stories carried by several sites

It describes the past. It does not forecast, and it gives no advice to buy or sell.

## Use it

Serve this folder from any web host, GitHub Pages included, and open `index.html`. On your own computer, with Node 22.13 or newer and nothing to install:

```sh
npm start          # opens a local server and prints its address
npm test
npm run collect    # fetches the newest prices and headlines into src/data/
```

The local server lets the page read only from itself, so there `npm run collect` is the way to get newer headlines. On GitHub Pages the page also asks for them directly.

Behind a company proxy, set `NODE_USE_ENV_PROXY=1` before `npm run collect`.

## Fresh data every hour

`.github/workflows/collect.yml` runs each hour on GitHub and saves what changed in `src/data/`. If a source does not answer, its last good data stays and the page says so.

| Source | Gives | Delay |
|---|---|---|
| [US EIA](https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=RBRTE&f=D) | Brent spot price, articles | Released about once a week |
| [US Federal Reserve H.10](https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm) | Rupees for a dollar | Released weekly |
| [GDELT Project](https://www.gdeltproject.org/) | Headlines and links | Minutes to hours |
| [OECD, through FRED](https://fred.stlouisfed.org/series/SPASTT01INM661N) | Indian share index, monthly | One to two months |

The share index in `src/data/market.json` (`shares`) is not fetched automatically. Add each new month by hand. No free official source gives a live crude price, so the Alerts tab lets you type today's.

## Alerts on your phone

1. In Telegram, create a bot with [BotFather](https://t.me/BotFather) and send it any message.
2. In this repository open Settings, Secrets and variables, Actions, and add `TELEGRAM_TOKEN` (from BotFather) and `TELEGRAM_CHAT` (your chat number).

The hourly run then sends each new alert once. It uses the levels in `DEFAULT_ALERTS` in `src/index.js`.

## For other Bloom functions

- `src/data/news.json`: records for function 02, instrument `NSE:NIFTY 50`
- `src/data/crude.json`: records for function 01. `FX:XBRUSD` is Brent in **US dollars**, `FX:USDINR` is the dollar in rupees. Both can be used as a feed address in Bloom Alerts (21).

```js
import { run } from "./src/index.js";
const { summary, events, shares, alerts } = run({ brent, rupee, shares, events, news, quotes });
```

## Files

| Path | Holds |
|---|---|
| `src/index.js` | The calculations. No network, storage or clock |
| `src/rules.js` | Company groups, studies, headline words and sources |
| `src/timeline.json` | Past events, each with its source |
| `src/feed.js`, `tools/` | Readers for the public sources |
| `src/hi.json` | Hindi text for every sentence on the page |
| `src/lib.js`, `src/kit.js`, `shared/` | Unmodified shared Bloom files |

The Hindi text has not been checked by a native speaker.
