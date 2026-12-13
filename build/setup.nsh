# Hook after the builder has included its normal process-check support. The
# uninstaller and silent updates keep their standard behavior.
!ifndef BUILD_UNINSTALLER
  !ifdef ONE_CLICK
    !macro customHeader
      !include "${BUILD_RESOURCES_DIR}\setup-window.nsh"
    !macroend
  !endif
!endif
