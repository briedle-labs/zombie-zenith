# Saved controls and callsign

P1 to P3 are `drive settings` on a fresh standard build.

- **P1 Title:** Invert Y starts off. The drive enters ECHO, selects Uplink and clicks the switch. Reload shows ECHO and Invert Y on.
- **P2 Measured aim:** pulls down, pauses, presses **Space** on the switch, resumes and repeats. The Uplink marker moves down with inversion and up without it. Check both pairs of level and pull screenshots. The switch label alone does not prove aim.
- **P3 Other settings:** changes sensitivity, volume and effects. After **Title**, reload and another start, the pause menu shows 1.05 sensitivity, 75 volume, low effects and the saved direction.
- **P4 Alternative default:** in a disposable checkout, `npm run build -- --invert-y`, then `drive settings --invert-y`. It starts on, and choosing off on the title survives reload. Restore with `npm run build`.

No drive moves the **Music** slider. Lower it one step from 70, choose **Title**, reload and start again. It must read 65.

This proves recall only for the same file and profile. The volume readout does not prove audible sound.
