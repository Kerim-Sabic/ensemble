# Hook after the builder has included its normal process-check support. The
# uninstaller and install-on-quit keep their standard behavior.
!ifndef BUILD_UNINSTALLER
  !ifdef ONE_CLICK
    # Free space before anything is removed, and every file in place after copying (setup-room.nsh).
    !include "${BUILD_RESOURCES_DIR}\setup-room.nsh"
    !macro customHeader
      # The stock installer does not declare DPI awareness, so on a 125%+ display
      # Windows draws it small and stretches the picture: soft text and logo. Declared
      # aware, setup-window.nsh (which already scales every size by the real DPI) draws
      # crisp at 100%, 150%, 200%. Silent runs have no window and are unaffected.
      ManifestDPIAware true
      !include "${BUILD_RESOURCES_DIR}\setup-window.nsh"
    !macroend
    # Only an explicit "Restart now" passes both flags. The stock launcher
    # prefers a .lnk, even when that shortcut still points at an old install.
    # Launch the file we just installed. Never pass elevated rights to the app.
    !macro customInstall
      ${if} ${isUpdated}
      ${andIf} ${isForceRun}
        StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        ${ifNot} ${UAC_IsAdmin}
          ClearErrors
          Exec '"$launchLink" --updated'
          ${ifNot} ${Errors}
            !insertmacro quitSuccess
          ${endIf}
          ClearErrors
        ${endIf}
        # Elevated or Exec failed. Fall through to the builder's
        # ExecShellAsUser with the same absolute executable path.
      ${endIf}
    !macroend
  !endif
!endif
