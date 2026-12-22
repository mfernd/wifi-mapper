# Wi-Fi Mapper

Draw your home, test the Wi-Fi in each room, and compare as many setups as you like: a moved box, another channel, a new router, an extra access point.

It is a static page with no account and no server of its own. Plans and results stay in your browser, and you can export them to a file.

## How to use it

1. **Draw your home.** Drag to draw rooms, or import a picture of your plan. Add a floor for each level, with its height.
2. **Measure.** Label the current setup, place the router, then go to a spot, tap it and start the test. One or two spots per room is enough.
3. **Read the results.** You get a heatmap per floor, a 3D view of the whole home, a table by room, and an explanation of what limits your Wi-Fi.
4. **Change something, then repeat.** Create a new setup, label it, and measure the same spots, shown as hollow dots. In the results, a switch goes from one setup to the next, and each is compared with the one you choose.

For a fair comparison, use the same device for every test, turn off mobile data and any VPN, and measure at a similar time of day.

Also record the **wired speed** from a computer plugged into the router. Without it, a slow internet line looks the same as slow Wi-Fi.

## What it measures

| Metric | Source |
| --- | --- |
| Download, upload, latency, jitter | Speed test against Cloudflare |
| Latency when busy | Latency during the transfers |
| Signal in dBm, band | Typed in by hand: browsers cannot read them |

- A test can use up to about 250 MB on a fast line.
- Cloudflare may limit repeated tests. The app says so when it happens.
- Speed tests cannot exceed your internet line, so Wi-Fi faster than the line is not visible.
- Colours between dots are estimates (inverse-distance weighting, with a penalty through walls).
- A change under 20% counts as unchanged, because repeated Wi-Fi tests vary that much.

## Deploy to GitHub Pages

1. Push to a GitHub repository with `main` as the default branch.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push again, or run the **Deploy to GitHub Pages** workflow by hand.

The build uses relative URLs, so any repository name works. For another static host, such as Cloudflare Pages, build with `pnpm build` and publish the `dist` folder.

## Run it at home without deploying

Needs Node 26 LTS, pnpm and [just](https://just.systems).

```sh
just dev
```

Open the “Network” address it prints on your phone, connected to the same Wi-Fi. If the page does not load, allow port 4180 in the computer's firewall. Results are saved per address, so export them before moving to a deployed copy.

## Development

Run `just` to list every command. The main ones:

```sh
just dev      # run the app
just check    # types
just test     # unit tests
just e2e      # browser tests against a local stand-in for the speed server
just ci       # all of the above, plus the build
```

Without just, the same scripts are in `package.json`: `pnpm install`, then `pnpm dev --host`.

`VITE_SPEED_TARGET` points the app at another server that implements Cloudflare's `/__down` and `/__up`.
