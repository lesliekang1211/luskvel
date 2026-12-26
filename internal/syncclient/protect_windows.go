package syncclient

import (
	"errors"
	"golang.org/x/sys/windows"
	"unsafe"
)

func Protect(data []byte, open bool) ([]byte, error) {
	if len(data) == 0 || len(data) > 1<<20 {
		return nil, errors.New("invalid device data")
	}
	in := windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
	var b windows.DataBlob
	var err error
	if open {
		err = windows.CryptUnprotectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &b)
	} else {
		err = windows.CryptProtectData(&in, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &b)
	}
	if err != nil {
		return nil, err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(b.Data)))
	buf := unsafe.Slice(b.Data, b.Size)
	defer clear(buf)
	return append([]byte{}, buf...), nil
}
