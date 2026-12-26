# TidyFollow

See who doesn't follow you back on Instagram, and unfollow the accounts you choose.

> **Warning:** automated unfollowing is against Instagram's terms and can get your account limited or blocked. No speed is guaranteed to be safe. Use it at your own risk. This project is not affiliated with Instagram or Meta.

> **Status:** early version. The automatic tests pass, but the extension has not been tried on real Instagram yet. Start with a very small list.

| | Website (`docs/`) | Chrome extension (`extension/`) |
|---|---|---|
| Works on | Phones and computers | Chrome on a computer |
| You give it | Your Instagram export file | Nothing, it uses the session already open in your browser |
| Shows who doesn't follow back | Yes | Yes |
| Unfollows for you | No, it links to each profile | Yes |

**Open the website:** https://abdallah-scout.github.io/tidy-follow/

Neither one asks for your password, and neither one sends your data anywhere. There is no server.

## Install the extension

1. Download this repository (**Code > Download ZIP**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Log in to Instagram in the same browser, with the language set to English.
5. Click the TidyFollow icon.

## Use it

1. **Scan my account** reads your followers and following lists.
2. Choose the rules: only people who don't follow back or everyone, names and keywords to keep, verified or private accounts to keep, unfollows per day, and the pause between them.
3. Check the preview and untick anyone you want to keep.
4. Press **Unfollow**. It works in its own pinned tab. Closing that tab pauses it.

## What it does to avoid mistakes

- Nothing is unfollowed before you see the list and confirm it.
- It does not start if the follower list is incomplete or more than 3 days old.
- Every Instagram account has its own lists, and the logged-in account is checked before each click.
- It only clicks buttons it knows. If the page is not in English, it stops.
- If Instagram blocks unfollowing, it stops for at least 48 hours.
- If your following count does not go down, it pauses.

It only unfollows. It will not follow, like, comment or send messages, and it has no features to hide from Instagram.

## Development

No build step and no dependencies. Run the tests with `npm test` (Node 22 or newer). Instagram changes its pages often, so expect to update `extension/page.js`.

## License

MIT
