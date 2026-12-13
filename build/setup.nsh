# Hook after the builder has included its normal process-check support. The
# uninstaller and silent updates keep their standard behavior.
!ifndef BUILD_UNINSTALLER
  !ifdef ONE_CLICK
    !macro customHeader
      # The stock installer does not declare DPI awareness, so on a 125%+ display
      # Windows draws it small and stretches the picture: soft text and logo. Declared
      # aware, setup-window.nsh (which already scales every size by the real DPI) draws
      # crisp at 100%, 150%, 200%. Silent runs have no window and are unaffected.
      ManifestDPIAware true
      !include "${BUILD_RESOURCES_DIR}\setup-window.nsh"
    !macroend
  !endif
!endif
