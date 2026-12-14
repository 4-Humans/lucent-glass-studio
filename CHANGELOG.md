# Changelog

What changed in each version of Lucent Glass Studio, newest first. The same notes are on the [Releases](https://github.com/4-Humans/lucent-glass-studio/releases) page.

## 0.9.0 (2026-12-15)

Release candidate for 1.0.

- **↺ only when it is needed.** The button that brings back our recommended value now shows only when the value differs from it. It comes in over 350 ms and leaves over 250 ms, the control beside it moving along; with less motion it appears at once. The empty places beside action buttons are gone.
- **Safer settings with Sync.** Before a write the plugin checks that data.json is still the file it read; when another device changed it meanwhile, it reads it again and keeps both changes. An unreadable file is no longer taken for a broken one, and nothing is written over it.
- **Load from file.** Only a whole saved file is accepted. A copy of the current settings is made first, and nothing changes when the settings file cannot be written.
- **Cleaner unload.** Timers, window changes and attributes of other plugins go back when Lucent Glass Studio is turned off.
- **Less work.** The marks for the theme run at most a few times a frame, and the sliders no longer search the page on every change.

## 0.4.2 (2026-12-14)

Goes with Lucent Glass 0.4.3, whose stylesheet now passes the directory's CSS checks.

- **Marks instead of `:has`.** The theme no longer asks the browser to look up a parent (`:has`) in its 95 places. The plugin now marks those places itself, once per change of the page: the active first tab, the open graph, the kind of a list window and so on. It looks the same as before, and the theme does less work while you type and click.
- **The theme's last forced rules.** Eight rules that must win over Obsidian's own forced values (less motion, the left drawer on phones, GistWise's find colour) moved from the theme into the plugin. They work only while Lucent Glass is on.
- **The theme in the directory.** About → «Open the theme in the directory» opens Lucent Glass in Obsidian's theme directory, where you can update it and read about it.

## 0.4.1 (2026-12-14)

Smaller fixes after the first review of Obsidian's community directory.

- **Styles the Obsidian way.** Places that moved or sized a panel now use Obsidian's style helpers and CSS custom properties, and the plugin's stylesheet no longer forces any rule. Nothing changes in how it looks.
- **Popout windows.** Code that works with a window now names it the way Obsidian asks for, so it behaves the same in every window.
- **One place for device settings.** The colour picker keeps its HEX or RGB mode only in Obsidian's own storage.

## 0.4.0 (2026-12-14)

The first public version.

- **Five looks and twelve ready sets** of the Lucent Glass theme, each with our advice and a way back to it.
- **Settings by group:** glass, background, selected item, text and colour, inside a note, dividers, toggles, window buttons and crosses, vibration.
- **Samples in the settings** show the change at once.
- **Save and load** your settings as a file to move them to another device.
- **Settings from another device.** When your settings change on another device while you are changing them here, both are kept.
- **Your accent colour comes back** when you turn the plugin off after choosing a ready set.
- Desktop, phone and tablet. English and Russian.
