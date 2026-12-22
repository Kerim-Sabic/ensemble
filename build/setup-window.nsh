# electron-builder 26 oneClick. SpiderBanner creates the second dialog just
# before CHECK_APP_RUNNING. Preserve both stock checks in their original order.
!macro customCheckAppRunning
  IfSilent +2
    Call EnsembleWindow
  # Puts the new version in place as a whole and ends there (setup-swap.nsh), with the builder's process checks and the
  # room check (setup-room.nsh) in it. When it comes back, the builder goes on its own way.
  # The window preview (scripts/visual/setup60.nsi) stands in for the process checks and has nothing to install.
  !ifdef ENSEMBLE_PREVIEW_SCALE
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
  !else
    !insertmacro ensembleSwapInstall
  !endif
!macroend

Var ensDpi
Var ensPanel
Var ensLogo
Var ensTrack
Var ensLight
# The line that says what is happening.
Var ensStatus

!macro place control left top width height
  System::Call 'kernel32::MulDiv(i ${left}, i $ensDpi, i 96)i.r0'
  System::Call 'kernel32::MulDiv(i ${top}, i $ensDpi, i 96)i.r1'
  System::Call 'kernel32::MulDiv(i ${width}, i $ensDpi, i 96)i.r2'
  System::Call 'kernel32::MulDiv(i ${height}, i $ensDpi, i 96)i.r3'
  System::Call 'user32::SetWindowPos(p ${control}, p 0, i r0, i r1, i r2, i r3, i 16)'
!macroend

!macro label value top height points weight light dark
  System::Call 'user32::CreateWindowExW(i 0,w "STATIC",w "${value}",i 0x50000081,i 0,i 0,i 1,i 1,p $HWNDPARENT,p 0,p 0,p 0)p.r5'
  !ifdef ENSEMBLE_PREVIEW_SCALE
    System::Call 'kernel32::MulDiv(i ${points},i $ensDpi,i 96)i.r6'
    CreateFont $6 "Segoe UI" $6 ${weight}
  !else
    CreateFont $6 "Segoe UI" ${points} ${weight}
  !endif
  SendMessage $5 ${WM_SETFONT} $6 0
  ${If} $ensLight == 1
    SetCtlColors $5 ${light} FBFAF7
  ${Else}
    SetCtlColors $5 ${dark} 090B10
  ${EndIf}
  !insertmacro place $5 12 ${top} 416 ${height}
!macroend

Function EnsembleWindow
  System::Store S
  FindWindow $ensPanel "#32770" "" $HWNDPARENT
  FindWindow $ensPanel "#32770" "" $HWNDPARENT $ensPanel
  GetDlgItem $ensTrack $ensPanel 1001
  GetDlgItem $9 $ensPanel 1000
  StrCmp $ensPanel 0 done
  StrCmp $ensTrack 0 done
  StrCmp $9 0 done
  # Keep the original dialog with the OS palette in high-contrast mode.
  System::Call '*(i 12,i 0,p 0)p.r0'
  System::Call 'user32::SystemParametersInfoW(i 66,i 12,p r0,i 0)'
  System::Call '*$0(i,i.r1)'
  System::Free $0
  IntOp $1 $1 & 1
  StrCmp $1 1 done
  ClearErrors
  ReadRegDWORD $ensLight HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
  IfErrors 0 +2
    StrCpy $ensLight 1
  System::Call 'user32::GetDpiForWindow(p $HWNDPARENT)i.r0'
  StrCpy $ensDpi 96
  ${If} $0 >= 96
  ${AndIf} $0 <= 384
    StrCpy $ensDpi $0
  ${EndIf}
  !ifdef ENSEMBLE_PREVIEW_SCALE
    StrCpy $ensDpi ${ENSEMBLE_PREVIEW_SCALE}
    StrCpy $ensLight ${ENSEMBLE_PREVIEW_LIGHT}
  !endif
  System::Call 'kernel32::MulDiv(i 68,i $ensDpi,i 96)i.r0'
  System::Call 'user32::LoadImageW(p 0,w "$PLUGINSDIR\installerHeaderico.ico",i 1,i r0,i r0,i 16)p.r1'
  StrCpy $ensLogo $1
  StrCmp $ensLogo 0 done
  SendMessage $HWNDPARENT 11 0 0
  # Keep the window center and account for the actual title bar and borders.
  System::Call '*(i,i,i,i)p.r0'
  System::Call 'user32::GetWindowRect(p $HWNDPARENT,p r0)'
  System::Call '*$0(i.r1,i.r2,i.r3,i.r4)'
  System::Call 'user32::GetClientRect(p $HWNDPARENT,p r0)'
  System::Call '*$0(i,i,i.r5,i.r6)'
  System::Free $0
  System::Call 'kernel32::MulDiv(i 440,i $ensDpi,i 96)i.r7'
  System::Call 'kernel32::MulDiv(i 282,i $ensDpi,i 96)i.r8'
  IntOp $5 $7 - $5
  IntOp $6 $8 - $6
  IntOp $3 $3 - $1
  IntOp $3 $3 + $5
  IntOp $4 $4 - $2
  IntOp $4 $4 + $6
  IntOp $5 $5 / 2
  IntOp $6 $6 / 2
  IntOp $1 $1 - $5
  IntOp $2 $2 - $6
  System::Call 'user32::SetWindowPos(p $HWNDPARENT,p 0,i r1,i r2,i r3,i r4,i 20)'
  System::Call 'user32::CreateWindowExW(i 0,w "STATIC",w "",i 0x54000000,i 0,i 0,i 1,i 1,p $HWNDPARENT,p 0,p 0,p 0)p.r5'
  ${If} $ensLight == 1
    SetCtlColors $5 FBFAF7 FBFAF7
  ${Else}
    SetCtlColors $5 090B10 090B10
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT,i 20,*i 1,i 4)'
  ${EndIf}
  !insertmacro place $5 0 0 440 282
  System::Call 'user32::CreateWindowExW(i 0,w "STATIC",w "",i 0x50000203,i 0,i 0,i 1,i 1,p $HWNDPARENT,p 0,p 0,p 0)p.r5'
  ${If} $ensLight == 1
    SetCtlColors $5 FBFAF7 FBFAF7
  ${Else}
    SetCtlColors $5 090B10 090B10
  ${EndIf}
  SendMessage $5 0x170 $ensLogo 0
  !insertmacro place $5 186 38 68 68
  !insertmacro label "Ensemble" 119 41 21 600 1E2027 F2F3F5
  # Leave room for two lines in longer translations.
  !insertmacro label "$(installing)" 160 46 11 400 4A4C57 C9CDD8
  StrCpy $ensStatus $5
  !insertmacro label "Version ${VERSION}" 231 28 10 400 5A5C67 A9AFBC
  # The labels above belong to the installer's working thread, which cannot answer a screen reader while it extracts.
  # The stock status label (behind them, on the window's own thread) can: it names the product, version and status.
  SendMessage $9 ${WM_SETTEXT} 0 "STR:Ensemble ${VERSION}: $(installing)"
  # The stock plugin owns the progress position. Do not simulate a percentage.
  !insertmacro place $ensPanel 68 206 304 8
  !insertmacro place $ensTrack -2 -2 308 12
  System::Call 'uxtheme::SetWindowTheme(p $ensTrack,w "",w "")'
  # Win32 COLORREF is BGR. Use violet on porcelain, mint on obsidian.
  ${If} $ensLight == 1
    SendMessage $ensTrack 0x409 0 0xF4516B
    SendMessage $ensTrack 0x2001 0 0xEAE6E4
  ${Else}
    SendMessage $ensTrack 0x409 0 0xB9D42A
    SendMessage $ensTrack 0x2001 0 0x453B30
  ${EndIf}
  SendMessage $HWNDPARENT 11 1 0
  System::Call 'user32::RedrawWindow(p $HWNDPARENT,p 0,p 0,i 0x185)'
  done:
  System::Store L
FunctionEnd
