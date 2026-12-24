# Late waves, guns and the Mast

No drive reaches these. The Lab plays later waves without drops, lockers, the Mast, the Pack or zombie squads.

- **W1 Posed pictures:** `uv run --script tools/look-zombie-zenith.py guns signs drops mast leaper fence busy --out output/look`, then open the JPGs. The fight is stubbed, so they prove looks and not behavior.
- **W2 Rules:** `npm test` covers a friend who joins on wave 6 and the 20 seconds a friend is left alone before **Deploy**. Run `node lab/balance.js` after any change to how hard the game is.

Check behavior by hand, on both screens of a room:

- **Wave 3:** the fifth kill leaves HOT MIC. When one player takes it, the other sees the banner and the name in the feed.
- **After wave 1 and wave 5:** the locker signs light, then the Mast. Each gun, upgrade or Mast purchase shows in the other player's feed. An ammo refill does not. **Q** and the wheel swap guns, and the reserve counts down for its owner.
- **Wave 8:** a Leaper crouches, shrieks and flies in an arc on both screens. Clearing the wave overclocks everyone. The Pack returns every fifth wave.
- **Wave 9 and later:** a fence marker appears where each zombie squad climbs, except on Pack waves.
- **Joining late:** a new friend who joins on wave 6 starts with $5,000.
