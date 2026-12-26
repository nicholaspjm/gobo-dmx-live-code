; A page of the Windows installer about usage data, with a box that turns it off.
;
; The app sends nothing until somebody says yes to it. The box is for a computer
; where the question should not be asked at all. It leaves a file beside the app,
; which main.ts looks for.
;
; A silent install shows no pages, and an update skips this one: the app has kept
; the answer by then.

!macro customPageAfterChangeDir
  Var UsageBox
  Var UsageOff

  Page custom UsagePageShow UsagePageLeave

  Function UsagePageShow
    ${if} ${isUpdated}
      Abort
    ${endif}
    !insertmacro MUI_HEADER_TEXT "Privacy" "What gobo sends about how it is used."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endif}

    ${NSD_CreateLabel} 0 0 100% 78u "gobo sends nothing about how you use it until you say yes. It asks once it is open.$\r$\n$\r$\nIf you do, it sends which features are used, when, and what goes wrong, with a random ID. It never sends your code, names you made up, or anything about your network. You can change your mind in the settings, and what was stored is deleted.$\r$\n$\r$\ngobo also asks GitHub whether there is a newer version."
    Pop $0

    ${NSD_CreateLink} 0 82u 100% 12u "Read the privacy policy: gobolive.cc/docs/privacy"
    Pop $0
    ${NSD_OnClick} $0 UsagePageRead

    ${NSD_CreateCheckbox} 0 102u 100% 12u "Never send usage data from this computer, and do not ask"
    Pop $UsageBox
    ${if} $UsageOff == ${BST_CHECKED}
      ${NSD_Check} $UsageBox
    ${endif}

    nsDialogs::Show
  FunctionEnd

  Function UsagePageRead
    Pop $0
    ExecShell "open" "https://gobolive.cc/docs/privacy/"
  FunctionEnd

  Function UsagePageLeave
    ${NSD_GetState} $UsageBox $UsageOff
  FunctionEnd
!macroend

; After the files are in place.
!macro customInstall
  ${if} $UsageOff == ${BST_CHECKED}
    FileOpen $0 "$INSTDIR\resources\usage-off" w
    FileClose $0
  ${endif}
!macroend
