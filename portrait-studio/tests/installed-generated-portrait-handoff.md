# Generate a private portrait and reopen it in Create

Test Lab case `portrait-studio:installed-generated-portrait-handoff`. Evidence marker `MEDIA-PORTRAIT-GENERATED-HANDOFF-004`. The receiving case is `create:editor-artifact`.

Start in the coordinated Blue window and repeat in the approved production window. Record the exact installed app versions, kernel commit and case marker. Verify that the approved local model is available or can wake within the host's configured resource floor. If the floor is unmet or the provider is unavailable, record the reason and stop before generation. Use one synthetic face or pet image known to work with the selected style. Use one disposable ordinary owner with Portrait creator, exporter and deleter and Create creator and editor. Use a separate ungranted test identity for the protected reads.

1. Open **Portrait Studio** and choose the synthetic image with **This device**. Confirm the subject crop, choose a style and press **Generate portrait** once. The page handles its automatic retry if the first response wakes the local provider. Verify one completed result in **Your portraits** and reopen the same result after reload. Record the selected style, completion status and the exact owned result identifier.
2. Use **Download the original** on that same card and retain the actual browser file. Independently fetch the protected original as the same owner. The separate ungranted test identity must be refused. Keep the downloaded file and protected original as separate local copies.
3. Use **Edit or send image… → Add image layer in Create** on the finished card. Name and save the receiving project. Reload, then reopen the exact saved project and verify that it contains one editable image layer from this handoff. Independently retrieve the new layer's protected asset through the reopened project's authorized source path. An ungranted test identity must be refused for that layer too.
4. Run the verifier on the original input, browser download, protected Portrait copy and protected Create layer. It fully decodes all four files, compares the independent copies and checks that the generated PNG differs from the input. Record its JSON next to the browser, version, owner and refusal observations. Use only local paths that belong to this synthetic case.

```bash
node portrait-studio/tests/verify-generated-portrait-handoff.mjs \
  INPUT_IMAGE DOWNLOADED_PNG PROTECTED_PNG REOPENED_CREATE_LAYER
```

The verifier uses the checkout's pinned Store toolchain. Set `STORE_CI_TOOLCHAIN` to a lockfile-matched toolchain directory if it lives in a different checkout. The image files and browser evidence come from the actual installed run.

5. Delete the exact synthetic receiving project and Portrait result using their supported controls, remove any owned saved source created by the run and retire the two fixture identities. Verify both tokens are refused, then close only the fixture tabs. Clear temporary local copies once the evidence has been retained. No publication, email or external recipient is part of the handoff.
